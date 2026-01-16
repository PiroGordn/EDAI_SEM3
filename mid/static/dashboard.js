//
// DASHBOARD.JS — FULL UPDATED VERSION
//

// ---------------------------------------------------
// LOGIN STATE
// ---------------------------------------------------
let uploadedResumeText = "";
let isScanning = false;

const rawUserId = window.USER_ID || "";
const userId = rawUserId ? parseInt(rawUserId, 10) : null;
const guestMode = window.GUEST_MODE === "true";

// Sidebar elements
const sidebar = document.getElementById("sidebar");
const sidebarToggle = document.getElementById("sidebarToggle");
const chatListEl = document.getElementById("chatList");
const newChatBtn = document.getElementById("newChatBtn");

// Chat elements
const messagesEl = document.getElementById("messages");
const chatSendBtn = document.getElementById("chatSend");
const chatMessageInput = document.getElementById("chatMessage");

// Resume elements
const uploadBox = document.getElementById("uploadBox");
const resumeInput = document.getElementById("resumeInput");
const fileName = document.getElementById("fileName");

const scanBtn = document.getElementById("scanBtn");
const clearBtn = document.getElementById("clearBtn");

let lastScanAnalysis = "";
let lastScanScore = 0;
let lastScanRawText = "";

let currentChatId = null;

// ---------------------------------------------------
// INITIALIZATION
// ---------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
    if (guestMode) {
        if (sidebar) sidebar.style.display = "none";
    } else {
        await loadChatList();

        const last = localStorage.getItem("lastChatId");
        if (last) {
            loadChat(parseInt(last));
            highlightChat(parseInt(last));
            currentChatId = parseInt(last);
        }
    }

    const downloadBtn = document.getElementById("downloadPdfBtn");
    if (downloadBtn) downloadBtn.onclick = downloadReportAsPDF;
    if (newChatBtn) {
    newChatBtn.onclick = async () => {
        if (!userId) {
            alert("Login required");
            return;
        }

        const res = await fetch(`/new_chat?user_id=${userId}`, {
            method: "POST"
        });

        const data = await res.json();
        const newId = data.chat_id;

        currentChatId = newId;
        clearMessages();

        // Add the new chat to top of sidebar
        prependChatToSidebar({
            chat_id: newId,
            title: "New chat"
        });

        highlightChat(newId);
        localStorage.setItem("lastChatId", newId);
    };
}
    setupSidebarToggle();
    setupPDFHandlers();
    setupChatHandlers();
    setupLogout();
});

// ---------------------------------------------------
// SIDEBAR TOGGLE
// ---------------------------------------------------
function setupSidebarToggle() {
    if (!sidebarToggle || !sidebar) return;

    sidebarToggle.onclick = () => {
        sidebar.classList.toggle("collapsed");
    };
}

// ---------------------------------------------------
// LOAD CHAT LIST
// ---------------------------------------------------
async function loadChatList() {
    if (!userId) return;
    if (!chatListEl) return;

    const res = await fetch(`/get_chats?user_id=${userId}`);
    const data = await res.json();

    chatListEl.innerHTML = "";

    if (!data.chats || data.chats.length === 0) {
        const empty = document.createElement("div");
        empty.className = "chat-item";
        empty.style.opacity = "0.5";
        empty.innerText = "No chats yet";
        chatListEl.appendChild(empty);
        return;
    }

    data.chats.forEach(chat => addChatToSidebar(chat));
}

// ---------------------------------------------------
// ADD CHAT ITEM (Existing or New)
// ---------------------------------------------------
function addChatToSidebar(chat) {
    if (!chatListEl) return;

    const item = document.createElement("div");
    item.className = "chat-item";
    item.dataset.chatId = chat.chat_id;

    // Entire row clickable
    item.onclick = () => {
        loadChat(chat.chat_id);
        highlightChat(chat.chat_id);
        currentChatId = chat.chat_id;
        localStorage.setItem("lastChatId", chat.chat_id);
    };

    const title = document.createElement("span");
    title.className = "chat-title";
    title.textContent = chat.title || "New chat";

    const del = document.createElement("span");
    del.className = "delete-chat";
    del.textContent = "✖";

    del.onclick = async (e) => {
        e.stopPropagation();
        await deleteChat(chat.chat_id);
        item.remove();
    };

    item.appendChild(title);
    item.appendChild(del);
    chatListEl.appendChild(item);
}

// ---------------------------------------------------
// PREPEND CHAT
// ---------------------------------------------------
function prependChatToSidebar(chat) {
    if (!chatListEl) return;

    const item = document.createElement("div");
    item.className = "chat-item";
    item.dataset.chatId = chat.chat_id;

    item.onclick = () => {
        loadChat(chat.chat_id);
        highlightChat(chat.chat_id);
        currentChatId = chat.chat_id;
        localStorage.setItem("lastChatId", chat.chat_id);
    };

    const title = document.createElement("span");
    title.className = "chat-title";
    title.textContent = chat.title || "New chat";

    const del = document.createElement("span");
    del.className = "delete-chat";
    del.textContent = "✖";

    del.onclick = async (e) => {
        e.stopPropagation();
        await deleteChat(chat.chat_id);
        item.remove();
    };

    item.appendChild(title);
    item.appendChild(del);
    chatListEl.prepend(item);
}

// ---------------------------------------------------
// HIGHLIGHT CHAT
// ---------------------------------------------------
function highlightChat(chatId) {
    if (!chatListEl) return;

    const items = chatListEl.querySelectorAll(".chat-item");

    items.forEach(el => {
        if (parseInt(el.dataset.chatId) === chatId) {
            el.classList.add("active");
        } else {
            el.classList.remove("active");
        }
    });
}

// ---------------------------------------------------
// LOAD CHAT CONTENT
// ---------------------------------------------------
async function loadChat(chatId) {
    clearMessages();

    const res = await fetch(`/get_chat_messages?chat_id=${chatId}`);
    const data = await res.json();

    if (data.messages) {
        data.messages.forEach(m => addMessageToUI(m.role, m.content));
    }

    const reportBox = document.getElementById("analysisResult");

    if (reportBox) {
        if (data.scan_report) {
            const clean = stripMarkdown(data.scan_report);
            reportBox.innerHTML = clean.replace(/\n/g, "<br>");
            lastScanAnalysis = clean;
            lastScanScore = data.scan_score ?? 0;
        } else {
            reportBox.innerHTML =
                "<p>Upload & scan a resume to see AI feedback here.</p>";
            lastScanAnalysis = "";
            lastScanScore = 0;
        }
    }

    if (data.scan_score !== null && data.scan_score !== undefined) {
        updateDonut(data.scan_score);
    } else {
        resetDonut();
    }

    scrollMessagesToBottom();
}

// ---------------------------------------------------
// CHAT SENDING
// ---------------------------------------------------
function setupChatHandlers() {
    if (!chatSendBtn || !chatMessageInput) return;

    chatSendBtn.onclick = sendMessage;

    chatMessageInput.addEventListener("keypress", e => {
        if (e.key === "Enter") {
            e.preventDefault();
            sendMessage();
        }
    });
}

async function sendMessage() {
    if (!messagesEl || !chatMessageInput) return;

    const text = chatMessageInput.value.trim();
    if (!text) return;

    chatMessageInput.value = "";
    addMessageToUI("user", text);
    appendBotPlaceholder();

    const payload = {
        message: text,
        chat_id: currentChatId,
        user_id: userId,
        resume_context: uploadedResumeText
    };

    const resp = await fetch("/send_message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let botText = "";

    while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        botText += decoder.decode(value);
        updateLastBotMessage(botText);
        scrollMessagesToBottom();
    }

    const newChatId = resp.headers.get("X-Chat-Id");
    if (newChatId) {
        currentChatId = parseInt(newChatId);
        highlightChat(currentChatId);
        loadChatList();
    }
}

// ---------------------------------------------------
// CHAT UI HELPERS
// ---------------------------------------------------
function addMessageToUI(role, content) {
    if (!messagesEl) return;

    const div = document.createElement("div");
    div.classList.add("msg", role);
    div.innerText = (role === "user" ? "User: " : "Bot: ") + content;
    messagesEl.appendChild(div);
}

function appendBotPlaceholder() {
    if (!messagesEl) return;

    const div = document.createElement("div");
    div.classList.add("msg", "bot");
    div.innerText = "Bot: ";
    messagesEl.appendChild(div);
}

function updateLastBotMessage(text) {
    if (!messagesEl) return;

    const last = messagesEl.querySelector(".msg.bot:last-child");
    if (last) last.innerText = "Bot: " + text;
}

function clearMessages() {
    if (!messagesEl) return;
    messagesEl.innerHTML = "";
}

function scrollMessagesToBottom() {
    if (!messagesEl) return;
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------------------------------------------------
// PDF HANDLERS (unchanged except for markdown cleanup)
// ---------------------------------------------------
function setupPDFHandlers() {
    if (!uploadBox || !resumeInput) return;

    uploadBox.onclick = () => resumeInput.click();

    resumeInput.addEventListener("change", () => {
        if (resumeInput.files.length > 0) {
            handlePDF(resumeInput.files[0]);
        }
    });

    uploadBox.addEventListener("dragover", e => {
        e.preventDefault();
        uploadBox.classList.add("dragging");
    });

    uploadBox.addEventListener("dragleave", () => {
        uploadBox.classList.remove("dragging");
    });

    uploadBox.addEventListener("drop", e => {
        e.preventDefault();
        uploadBox.classList.remove("dragging");

        if (e.dataTransfer.files.length > 0) {
            handlePDF(e.dataTransfer.files[0]);
        }
    });

    if (scanBtn) scanBtn.onclick = scanResume;
    if (clearBtn) clearBtn.onclick = clearResume;
}

function handlePDF(file) {
    if (!file || file.type !== "application/pdf") {
        alert("Please upload a valid PDF.");
        return;
    }
    if (fileName) fileName.textContent = file.name;
}

async function scanResume() {
    if (!resumeInput || !document.getElementById("analysisResult")) return;

    if (!resumeInput.files.length) {
        alert("Upload a resume first.");
        return;
    }

    if (guestMode) {
        alert("Please login to scan resumes.");
        return;
    }

    const formData = new FormData();
    formData.append("file", resumeInput.files[0]);

    startProgress();

    const res = await fetch("/analyze", {
        method: "POST",
        body: formData
    });

    stopProgress();

    let data;
    try {
        data = await res.json();
    } catch {
        document.getElementById("analysisResult").innerHTML =
            `<p style="color:red;font-weight:bold;">Unknown server error.</p>`;
        updateDonut(0);
        uploadedResumeText = "";
        return;
    }

    if (!res.ok || data.error) {
        document.getElementById("analysisResult").innerHTML =
            `<p style="color:red;font-weight:bold;">${data.error || "Scan failed."}</p>`;
        updateDonut(0);
        uploadedResumeText = "";
        return;
    }

    uploadedResumeText = data.text || "";

    const clean = stripMarkdown(data.analysis);

    document.getElementById("analysisResult").innerHTML =
        clean.replace(/\n/g, "<br>");

    updateDonut(data.score ?? 0);

    lastScanAnalysis = clean;
    lastScanScore = data.score ?? 0;
    lastScanRawText = data.text || "";

    if (currentChatId) {
        fetch("/save_scan", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                chat_id: currentChatId,
                report: clean,
                score: data.score ?? 0
            })
        });
    }
}

function clearResume() {
    if (resumeInput) resumeInput.value = "";
    if (fileName) fileName.textContent = "";
    uploadedResumeText = "";
    const resBox = document.getElementById("analysisResult");
    if (resBox) {
        resBox.innerHTML =
            "<p>Upload & scan a resume to see AI feedback here.</p>";
    }
    resetDonut();
}

// ---------------------------------------------------
// DONUT WIDGET
// ---------------------------------------------------
function updateDonut(score) {
    const circle = document.querySelector(".donut-segment");
    const text = document.getElementById("scoreValue");

    const radius = 100;
    const circumference = 2 * Math.PI * radius;

    const offset = circumference - (score / 100) * circumference;

    circle.style.strokeDasharray = circumference;
    circle.style.strokeDashoffset = offset;

    text.textContent = score + "%";
}

function resetDonut() {
    updateDonut(0);
}

// ---------------------------------------------------
// PROGRESS BAR
// ---------------------------------------------------
let progressInterval;

function startProgress() {
    const bar = document.getElementById("progressBar");
    if (!bar) return;

    let width = 5;
    bar.style.width = width + "%";

    progressInterval = setInterval(() => {
        width += 1;
        if (width > 95) width = 95;
        bar.style.width = width + "%";
    }, 60);
}

function stopProgress() {
    clearInterval(progressInterval);
    const bar = document.getElementById("progressBar");
    if (bar) bar.style.width = "100%";
}

// ---------------------------------------------------
// LOGIN / LOGOUT
// ---------------------------------------------------
function setupLogout() {
    const logoutBtn = document.getElementById("logoutBtn");
    const loginBtn = document.getElementById("loginBtn");

    if (logoutBtn) {
        logoutBtn.onclick = async () => {
            await fetch("/logout", { method: "POST" });
            window.location.href = "/login";
        };
    }

    if (loginBtn) {
        loginBtn.onclick = () => {
            window.location.href = "/login";
        };
    }
}

async function deleteChat(chatId) {
    const res = await fetch("/delete_chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chat_id: chatId })
    });

    const data = await res.json();
    if (data.success) {
        loadChatList();
        clearMessages();
        currentChatId = null;
    } else {
        alert(data.error || "Failed to delete chat.");
    }
}

// ---------------------------------------------------
// PDF GENERATION + HELPERS
// ---------------------------------------------------
async function downloadReportAsPDF() {
    const { jsPDF } = window.jspdf;

    if (!lastScanAnalysis) {
        alert("Please scan a resume first.");
        return;
    }

    const donutEl = document.querySelector(".donut-wrapper");

    const pdf = new jsPDF("p", "pt", "a4");
    let y = 40;

    pdf.setFontSize(24);
    pdf.setFont(undefined, "bold");
    pdf.text("Resume Scan Report", 40, y);
    pdf.setFont(undefined, "normal");
    y += 40;

    pdf.setFontSize(14);
    pdf.text("ATS Score: " + lastScanScore + "%", 40, y);
    y += 20;

    const donutCanvas = await html2canvas(donutEl, { scale: 2 });
    const donutImg = donutCanvas.toDataURL("image/png");

    pdf.addImage(donutImg, "PNG", 150, y, 180, 180);
    y += 220;

    pdf.setFontSize(16);
    pdf.setFont(undefined, "bold");
    pdf.text("AI Resume Analysis", 40, y);
    pdf.setFont(undefined, "normal");
    y += 30;

    pdf.setFontSize(11);

    const marginLeft = 40;
    const marginTop = 40;
    const pageHeight = pdf.internal.pageSize.height;

    const lines = pdf.splitTextToSize(lastScanAnalysis, 520);
    let cursorY = y;

    lines.forEach(line => {
        if (cursorY + 20 > pageHeight) {
            pdf.addPage();
            cursorY = marginTop;
        }

        if (isHeading(line)) {
            pdf.setFont(undefined, "bold");
            pdf.text(line, marginLeft, cursorY);
            pdf.setFont(undefined, "normal");
            cursorY += 18;
            return;
        }

        pdf.text(line, marginLeft, cursorY);
        cursorY += 14;
    });

    pdf.save("resume_report.pdf");
}

function isHeading(line) {
    if (typeof line !== "string") {
        line = String(line);
    }

    return (
        line.startsWith("Executive Summary") ||
        line.startsWith("Key Strengths") ||
        line.startsWith("Areas for Improvement") ||
        line.startsWith("ATS & Formatting Observations") ||
        line.startsWith("Recommendations for Higher Impact")
    );
}

function stripMarkdown(md) {
    if (!md) return "";

    return md
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/\*\*(.*?)\*\*/g, "$1")
        .replace(/\*(.*?)\*/g, "$1")
        .replace(/^\s*[\*\-]\s+/gm, "• ")
        .replace(/<\/?[^>]+(>|$)/g, "")
        .trim();
}
