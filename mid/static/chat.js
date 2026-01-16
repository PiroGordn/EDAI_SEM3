// chat.js

let isLoggedIn = false;
let guestMode = false;
let userId = null;
let currentChatId = null;

const sidebar = document.getElementById("sidebar");
const mainContent = document.getElementById("mainContent");
const toggleSidebarBtn = document.getElementById("toggleSidebarBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");
const newChatBtn = document.getElementById("newChatBtn");
const chatListEl = document.getElementById("chatList");
const messagesEl = document.getElementById("messages");
const chatForm = document.getElementById("chatForm");
const userInput = document.getElementById("userInput");
const uploadPdfBtn = document.getElementById("uploadPdfBtn");
const pdfInput = document.getElementById("pdfInput");
const logoutBtn = document.getElementById("logoutBtn");

// ---------- INIT ----------

window.addEventListener("DOMContentLoaded", () => {
    loadSessionState();

    // FIX: Only run login redirect if chat UI exists
    if (document.getElementById("chatForm")) {
        if (!isLoggedIn && !guestMode) {
            window.location.href = "/login";
            return;
        }
    }

    setupSidebarControls();
    setupChatForm();
    setupPdfUpload();
    setupLogout();

    if (guestMode) {
        if (sidebar) sidebar.style.display = "none";
        if (mainContent) mainContent.classList.add("main-expanded");
    } else if (isLoggedIn && userId) {
        loadChatList();
    }
});

function loadSessionState() {
    const storedUserId = localStorage.getItem("userId");
    const storedGuest = localStorage.getItem("guestMode");

    guestMode = storedGuest === "1";
    isLoggedIn = !!storedUserId && !guestMode;
    userId = storedUserId ? parseInt(storedUserId, 10) : null;
}

// ---------- SIDEBAR ----------

function setupSidebarControls() {
    toggleSidebarBtn?.addEventListener("click", () => {
        sidebar.classList.toggle("sidebar-open");
    });

    closeSidebarBtn?.addEventListener("click", () => {
        sidebar.classList.remove("sidebar-open");
    });

    newChatBtn?.addEventListener("click", handleNewChatClick);
}

function handleNewChatClick() {
    if (!isLoggedIn || !userId) return;

    fetch(`/new_chat?user_id=${encodeURIComponent(userId)}`, {
        method: "POST"
    })
        .then(res => res.json())
        .then(data => {
            currentChatId = data.chat_id;
            clearMessages();
            loadChatList().then(() => highlightActiveChat(currentChatId));
        });
}

// ---------- CHAT LIST ----------

function loadChatList() {
    if (!isLoggedIn || !userId) return Promise.resolve();

    return fetch(`/get_chats?user_id=${encodeURIComponent(userId)}`)
        .then(res => res.json())
        .then(data => {
            chatListEl.innerHTML = "";

            if (!data.chats?.length) {
                const empty = document.createElement("div");
                empty.className = "chat-item";
                empty.style.opacity = "0.6";
                empty.textContent = "No chats yet.";
                chatListEl.appendChild(empty);
                return;
            }

            data.chats.forEach(chat => {
                const el = document.createElement("div");
                el.className = "chat-item";
                el.dataset.chatId = chat.chat_id;
                el.textContent = chat.title || "New chat";
                el.addEventListener("click", () => {
                    loadChat(chat.chat_id);
                    highlightActiveChat(chat.chat_id);
                    sidebar.classList.remove("sidebar-open");
                });
                chatListEl.appendChild(el);
            });
        });
}

function highlightActiveChat(chatId) {
    chatListEl.querySelectorAll(".chat-item").forEach(item => {
        item.classList.toggle("active", parseInt(item.dataset.chatId) === chatId);
    });
}

// ---------- LOAD MESSAGES ----------

function loadChat(chatId) {
    currentChatId = chatId;
    clearMessages();

    fetch(`/get_chat_messages?chat_id=${encodeURIComponent(chatId)}`)
        .then(res => res.json())
        .then(data => {
            data.messages?.forEach(m => addMessageToUI(m.role, m.content));
            scrollMessagesToBottom();
        });
}

// ---------- SEND MESSAGE (streaming) ----------

function setupChatForm() {
    if (!chatForm) return;

    chatForm.addEventListener("submit", (e) => {
        e.preventDefault();

        const text = userInput.value.trim();
        if (!text) return;

        addMessageToUI("user", text);
        scrollMessagesToBottom();
        userInput.value = "";

        sendMessageToServer(text);
    });

    userInput?.addEventListener("input", () => {
        userInput.style.height = "auto";
        userInput.style.height = userInput.scrollHeight + "px";
    });
}

async function sendMessageToServer(text) {
    const payload = {
        user_id: isLoggedIn && !guestMode ? userId : null,
        chat_id: isLoggedIn && !guestMode ? currentChatId : null,
        message: text
    };

    const res = await fetch("/send_message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });

    // NEW CHAT ID?
    const newChatId = res.headers.get("X-Chat-Id");
    if (newChatId && !currentChatId) {
        currentChatId = parseInt(newChatId, 10);
        await loadChatList();
        highlightActiveChat(currentChatId);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();

    const msgEl = document.createElement("div");
    msgEl.classList.add("message", "message-assistant");
    messagesEl.appendChild(msgEl);

    let done = false;
    while (!done) {
        const { value, done: doneReading } = await reader.read();
        done = doneReading;

        if (value) {
            const chunk = decoder.decode(value, { stream: true });
            msgEl.textContent += chunk;
            scrollMessagesToBottom();
        }
    }
}

// ---------- UI HELPERS ----------

function addMessageToUI(role, content) {
    const el = document.createElement("div");
    el.classList.add("message", role === "user" ? "message-user" : "message-assistant");
    el.textContent = content;
    messagesEl.appendChild(el);
}

function clearMessages() {
    messagesEl.innerHTML = "";
}

function scrollMessagesToBottom() {
    messagesEl.scrollTop = messagesEl.scrollHeight;
}

// ---------- PDF UPLOAD ----------

function setupPdfUpload() {
    if (!uploadPdfBtn || !pdfInput) return;

    uploadPdfBtn.addEventListener("click", () => {
        if (!isLoggedIn || guestMode) {
            alert("Please log in to upload PDFs.");
            window.location.href = "/login";
            return;
        }
        pdfInput.click();
    });

    pdfInput.addEventListener("change", () => {
        const file = pdfInput.files[0];
        if (file) uploadPdf(file);
    });
}

function uploadPdf(file) {
    const formData = new FormData();
    formData.append("file", file);

    fetch("/analyze", { method: "POST", body: formData })
        .then(res => res.json())
        .then(data => console.log("PDF Analysis:", data));
}

// ---------- LOGOUT ----------

function setupLogout() {
    logoutBtn?.addEventListener("click", () => {
        localStorage.removeItem("userId");
        localStorage.removeItem("guestMode");
        window.location.href = "/login";
    });
}
