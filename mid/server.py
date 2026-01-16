import os
import sqlite3
import re
import pdfplumber
import requests

from flask import (
    Flask, request, jsonify, render_template,
    session, redirect, g, Response, stream_with_context
)
from werkzeug.security import generate_password_hash, check_password_hash
from flask_cors import CORS

# -------------------------------------------------
# Flask Setup
# -------------------------------------------------
app = Flask(__name__)
app.secret_key = "supersecretkey"
CORS(app)

# LM Studio HTTP API endpoint
LMSTUDIO_URL = "http://localhost:1234/v1/completions"
MODEL_NAME = "llama-3.2-3b-instruct"

# -------------------------------------------------
# DB Setup
# -------------------------------------------------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "app.db")


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_):
    db = g.pop("db", None)
    if db:
        db.close()


def init_db():
    db = get_db()

    db.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL
        );
    """)

    db.execute("""
        CREATE TABLE IF NOT EXISTS chats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            title TEXT,
            created_at TEXT DEFAULT (datetime('now'))
        );
    """)

    db.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            chat_id INTEGER,
            role TEXT,
            content TEXT,
            created_at TEXT DEFAULT (datetime('now'))
        );
    """)

    # --- NEW: add per-chat scan storage columns if they don't exist ---
    try:
        db.execute("ALTER TABLE chats ADD COLUMN scan_report TEXT;")
    except Exception:
        pass

    try:
        db.execute("ALTER TABLE chats ADD COLUMN scan_score INTEGER;")
    except Exception:
        pass
    # -----------------------------------------------------------------

    db.commit()


# -------------------------------------------------
# LM Studio HTTP API Function
# -------------------------------------------------
def format_prompt(user_msg):
    return f"""
<|begin_of_text|><|start_header_id|>user<|end_header_id|>

{user_msg}

<|start_header_id|>assistant<|end_header_id|>
"""


def call_lmstudio(user_msg, temperature=0.4, max_tokens=1000):
    print("CALLING LM STUDIO. WITH: ", user_msg)
    try:
        resp = requests.post(
            "http://localhost:1234/v1/chat/completions",
            json={
                "model": MODEL_NAME,
                "messages": [
                    {"role": "user", "content": user_msg}
                ],
                "temperature": temperature,
                "max_tokens": max_tokens,
                "stream": False
            },
            timeout=120
        )
        print("lmstudio response:", resp.text)
        data = resp.json()
        return data["choices"][0]["message"]["content"].strip()

    except Exception as e:
        return f"[AI error: {e}]"


# -------------------------------------------------
# Routes: Login / Register / Logout
# -------------------------------------------------
@app.route("/")
def index():
    return redirect("/login")


def get_user_by_username(username):
    db = get_db()
    return db.execute(
        "SELECT id, username, password_hash FROM users WHERE username=?",
        (username,)
    ).fetchone()


@app.post("/do_login")
def do_login():
    data = request.get_json()
    username = data.get("username", "")
    password = data.get("password", "")

    user = get_user_by_username(username)
    if not user or not check_password_hash(user["password_hash"], password):
        return jsonify({"success": False, "error": "Invalid username or password"})

    session["user_id"] = user["id"]
    session["username"] = user["username"]
    session["guest"] = False

    return jsonify({"success": True, "user_id": user["id"]})


@app.route("/login", methods=["GET", "POST"])
def login():
    if session.get("username") and not session.get("guest"):
        return redirect("/dashboard")

    if request.method == "POST":
        username = request.form["username"].strip()
        password = request.form["password"].strip()

        user = get_db().execute(
            "SELECT * FROM users WHERE username=?", (username,)
        ).fetchone()

        if user and check_password_hash(user["password_hash"], password):
            session["username"] = user["username"]
            session["user_id"] = user["id"]
            session["guest"] = False
            return redirect("/dashboard")

        return render_template("login.html", error="Invalid credentials")

    return render_template("login.html")


@app.route("/register", methods=["GET", "POST"])
def register():
    if request.method == "POST":
        username = request.form["username"].strip()
        password = request.form["password"].strip()

        if not username or not password:
            return render_template("register.html", error="Required fields missing")

        db = get_db()
        exists = db.execute(
            "SELECT id FROM users WHERE username=?", (username,)
        ).fetchone()

        if exists:
            return render_template("register.html", error="Username already exists")

        db.execute(
            "INSERT INTO users(username, password_hash) VALUES(?,?)",
            (username, generate_password_hash(password))
        )
        db.commit()

        user = db.execute(
            "SELECT id, username FROM users WHERE username=?", (username,)
        ).fetchone()

        session["username"] = user["username"]
        session["user_id"] = user["id"]
        session["guest"] = False

        return redirect("/dashboard")

    return render_template("register.html")


@app.route("/logout", methods=["POST"])
def logout():
    session.clear()
    return redirect("/login")


# -------------------------------------------------
# Dashboard
# -------------------------------------------------
@app.route("/dashboard")
def dashboard():
    guest = request.args.get("guest")

    if guest == "1":
        session["guest"] = True
        session.pop("username", None)
        session.pop("user_id", None)
        return render_template("dashboard.html")

    if "username" not in session:
        return redirect("/login")

    session["guest"] = False
    return render_template("dashboard.html")


# -------------------------------------------------
# PDF Analysis
# -------------------------------------------------
@app.route("/analyze", methods=["POST"])
def analyze_pdf():
    # Guest restriction
    if session.get("guest"):
        return jsonify({"error": "Login required"}), 403

    # File validation
    if "file" not in request.files:
        return jsonify({"error": "No file uploaded"}), 400

    pdf_file = request.files["file"]
    temp_path = os.path.join(BASE_DIR, "uploaded.pdf")
    pdf_file.save(temp_path)

    # Extract text from PDF
    try:
        with pdfplumber.open(temp_path) as pdf:
            content = "\n".join(page.extract_text() or "" for page in pdf.pages)
    except Exception:
        return jsonify({"error": "Failed to read PDF"}), 400

    if not content.strip():
        return jsonify({"error": "PDF contains no readable text"}), 400

    # quick resume keyword check
    resume_keywords = ["experience", "education", "skills", "projects", "work", "employment", "summary"]

    if not any(k.lower() in content.lower() for k in resume_keywords):
        return jsonify({"error": "This PDF does not appear to be a resume."}), 400

    # ----------------------------------------------------------
    # Hybrid prompt: readable analysis + JSON block (structured)
    # ----------------------------------------------------------
    prompt = f"""
You are an AI resume analysis assistant.

FIRST, produce a polished and highly structured professional resume analysis in clear,
formal language. Your output MUST follow this format and tone:

1. Executive Summary  
   A 3–4 sentence overview evaluating the candidate’s overall profile, clarity, and impact.

2. Key Strengths  
   Present 4–7 bullet points.  
   Focus on accomplishments, writing clarity, technical depth, and overall resume positioning.

3. Areas for Improvement  
   Present 4–7 bullet points.  
   Make the feedback constructive, specific, and actionable.

4. ATS & Formatting Observations  
   Comment on keyword usage, clarity, sectioning, consistency, and scan-friendliness.

5. Recommendations for Higher Impact  
   Provide 3–6 well-crafted suggestions that would significantly improve the resume’s performance.

Ensure the writing is professional, concise, and reads like a career consultant’s report.
Avoid casual language. Do NOT include the score in this section.


AFTER the human-readable report,
output a final JSON block EXACTLY in this format:

###JSON_START###
{{
  "score": <integer between 0 and 100>
}}
###JSON_END###

Do NOT add any explanation after JSON.
Do NOT wrap the JSON in backticks.

Resume text:
{content}
"""

    # Call LM Studio
    ai_text = call_lmstudio(prompt, temperature=0.15, max_tokens=800)

    # ----------------------------------------------------------
    # Extract ATS Score safely using tolerant pattern
    # ----------------------------------------------------------
    import json as _json
    import re as _re

    score = 60  # fallback if everything fails

    try:
        # This regex accepts:
        # ###JSON_START###
        # ### JSON_START ###
        # ###    JSON_START    ###
        pattern = r"###\s*JSON_START\s*###(.*?)###\s*JSON_END\s*###"

        match = _re.search(pattern, ai_text, _re.S | _re.I)
        if match:
            json_block = match.group(1).strip()

            # Parse JSON
            parsed = _json.loads(json_block)

            if "score" in parsed:
                score = int(parsed["score"])

            # Remove the JSON block from the visible analysis
            ai_text = _re.sub(pattern, "", ai_text, flags=_re.S | _re.I).strip()

    except Exception as e:
        print("Score extraction error:", e)

    # ----------------------------------------------------------
    # Return readable analysis + correct score
    # ----------------------------------------------------------
    return jsonify({
        "analysis": ai_text,   # cleaned, human-readable text
        "score": score,        # accurate ATS score
        "text": content        # raw extracted PDF text
    })


# -------------------------------------------------
# Save scan result PER CHAT (NEW)
# -------------------------------------------------
@app.post("/save_scan")
def save_scan():
    data = request.get_json() or {}
    chat_id = data.get("chat_id")
    report = data.get("report")
    score = data.get("score")

    if not chat_id:
        return jsonify({"success": False, "error": "Missing chat_id"}), 400

    db = get_db()
    db.execute(
        "UPDATE chats SET scan_report=?, scan_score=? WHERE id=?",
        (report, score, chat_id)
    )
    db.commit()

    return jsonify({"success": True})


# -------------------------------------------------
# Chat History
# -------------------------------------------------
@app.route("/get_chats")
def get_chats():
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify({"chats": []})

    db = get_db()

    rows = db.execute("""
        SELECT id AS chat_id, title
        FROM chats
        WHERE user_id = ?
        ORDER BY datetime(created_at) DESC
    """, (user_id,)).fetchall()

    chats = []
    for row in rows:
        chats.append({
            "chat_id": row["chat_id"],
            "title": row["title"] if row["title"] else "New chat"
        })

    return jsonify({"chats": chats})



@app.route("/get_chat_messages")
def get_chat_messages():
    chat_id = request.args.get("chat_id", type=int)
    if not chat_id:
        return jsonify({"messages": []})

    db = get_db()
    rows = db.execute("""
        SELECT role, content, created_at
        FROM messages
        WHERE chat_id=?
        ORDER BY datetime(created_at) ASC
    """, (chat_id,)).fetchall()

    # NEW: also fetch per-chat scan data
    chat_row = db.execute(
        "SELECT scan_report, scan_score FROM chats WHERE id=?",
        (chat_id,)
    ).fetchone()

    return jsonify({
        "messages": [
            {"role": r["role"], "content": r["content"], "created_at": r["created_at"]}
            for r in rows
        ],
        "scan_report": chat_row["scan_report"] if chat_row else None,
        "scan_score": chat_row["scan_score"] if chat_row else None
    })


@app.route("/new_chat", methods=["POST"])
def new_chat():
    user_id = request.args.get("user_id", type=int)
    if not user_id:
        return jsonify({"error": "Login required"}), 403

    db = get_db()
    cur = db.execute(
        "INSERT INTO chats(user_id, title) VALUES(?, 'New chat')",
        (user_id,)
    )
    db.commit()

    return jsonify({"chat_id": cur.lastrowid})


@app.route("/delete_chat", methods=["POST"])
def delete_chat():
    data = request.get_json() or {}
    chat_id = data.get("chat_id")

    if not chat_id:
        return jsonify({"success": False, "error": "Missing chat_id"}), 400

    user_id = session.get("user_id")
    if not user_id:
        return jsonify({"success": False, "error": "Login required"}), 403

    db = get_db()

    # Make sure the chat belongs to the user
    row = db.execute(
        "SELECT id FROM chats WHERE id=? AND user_id=?",
        (chat_id, user_id)
    ).fetchone()
    if not row:
        return jsonify({"success": False, "error": "Chat not found"}), 404

    # Delete messages THEN chat
    db.execute("DELETE FROM messages WHERE chat_id=?", (chat_id,))
    db.execute("DELETE FROM chats WHERE id=?", (chat_id,))
    db.commit()

    return jsonify({"success": True})


# -------------------------------------------------
# Fake Streaming (UI-friendly)
# -------------------------------------------------
def fake_stream(text, size=30):
    for i in range(0, len(text), size):
        yield text[i:i+size]


# -------------------------------------------------
# Chat Generation Route
# -------------------------------------------------
@app.route("/send_message", methods=["POST"])
def send_message():
    data = request.get_json() or {}

    user_msg = data.get("message", "").strip()

    # -------------------------
    # Resume context handling
    # -------------------------
    resume_context = data.get("resume_context", "")
    if not resume_context:
        resume_context = session.get("resume_context", "")
    resume_context = resume_context.strip()

    # -------------------------
    # Resume-topic-only guard
    # (must appear AFTER user_msg is read,
    # but BEFORE AI or DB)
    # -------------------------
    resume_terms = ["resume", "cv", "cover letter", "job", "interview", "ats", "career"]

    if not any(t in user_msg.lower() for t in resume_terms):
        # No chat id yet → no header needed
        def guard_stream():
            msg = (
                "I can only assist with resumes, careers, ATS optimization, "
                "interview preparation, and related topics."
            )
            for chunk in fake_stream(msg):
                yield chunk

        return Response(
            stream_with_context(guard_stream()),
            mimetype="text/plain",
            headers={}   # IMPORTANT: do NOT reference incoming_chat_id here
        )

    # -------------------------
    # Build prompt with resume context
    # -------------------------
    full_prompt = user_msg
    if resume_context:
        full_prompt = (
            "You are an AI Resume Assistant. Use BOTH the user's message and the resume context.\n\n"
            f"Resume Context:\n{resume_context}\n\n"
            f"User Query:\n{user_msg}\n"
        )

    # -------------------------
    # User & chat ID extraction
    # -------------------------
    incoming_chat_id = data.get("chat_id")
    incoming_user_id = data.get("user_id")

    user_id = incoming_user_id or session.get("user_id")
    guest = user_id is None

    # -------------------------
    # GUEST MODE (no DB)
    # -------------------------
    if guest:
        ai_text = call_lmstudio(full_prompt, temperature=0.2
        , max_tokens=200)
        return Response(
            stream_with_context(fake_stream(ai_text)),
            mimetype="text/plain"
        )

    # -------------------------
    # LOGGED-IN MODE
    # -------------------------
    db = get_db()

    # Create chat if needed
    if not incoming_chat_id:
        cur = db.execute(
            "INSERT INTO chats(user_id, title) VALUES(?, 'New chat')",
            (user_id,)
        )
        db.commit()
        chat_id = cur.lastrowid
    else:
        chat_id = incoming_chat_id

    # Save user message
    db.execute(
        "INSERT INTO messages(chat_id, role, content) VALUES(?, 'user', ?)",
        (chat_id, user_msg)
    )
    db.commit()
    row = db.execute("SELECT title FROM chats WHERE id=?", (chat_id,)).fetchone()

    if row and row["title"] == "New chat":
        # Ask LM Studio for a 3-word title
        title_prompt = (
            f"Create a short, 3–5 word title summarizing this message:\n\n{user_msg}\n\n"
            "Return ONLY the title, no quotes."
        )

        new_title = call_lmstudio(title_prompt).strip()
        new_title = " ".join(new_title.split()[:5])  # enforce max 5 words

        # Update title
        db.execute("UPDATE chats SET title=? WHERE id=?", (new_title, chat_id))
        db.commit()

    # -------------------------
    # AI RESPONSE
    # -------------------------
    ai_text = call_lmstudio(full_prompt, temperature=0.2, max_tokens=200)

    def stream_and_save():
        full = ""
        for chunk in fake_stream(ai_text):
            full += chunk
            yield chunk

        # save bot msg after stream ends
        db2 = get_db()
        db2.execute(
            "INSERT INTO messages(chat_id, role, content) VALUES(?, 'assistant', ?)",
            (chat_id, full)
        )
        db2.commit()

    return Response(
        stream_with_context(stream_and_save()),
        mimetype="text/plain",
        headers={"X-Chat-Id": str(chat_id)}
    )

@app.route("/resume-templates")
def resume_templates():
    import json, os

    json_path = os.path.join("static", "templates.json")

    with open(json_path, "r") as f:
        templates = json.load(f)

    return render_template("restemplates.html", templates=templates)

# -------------------------------------------------
# Main
# -------------------------------------------------
if __name__ == "__main__":
    with app.app_context():
        init_db()
    app.run(debug=True)
