// login.js — FINAL VERSION (fixed login state & registration)

document.addEventListener("DOMContentLoaded", () => {

    // ---------------------------------------------------
    // LOGIN HANDLER
    // ---------------------------------------------------
    const loginBtn = document.getElementById("loginBtn");
    if (loginBtn) {
        loginBtn.addEventListener("click", async () => {

            let username = document.getElementById("username").value.trim();
            let password = document.getElementById("password").value.trim();

            let res = await fetch("/do_login", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({username, password})
            });

            let data = await res.json();

            if (data.success) {

                // SAVE LOGIN STATE FOR DASHBOARD & CHAT
                localStorage.setItem("userId", data.user_id);
                localStorage.setItem("guestMode", "0");

                window.location.href = "/dashboard";

            } else {
                document.getElementById("loginError").innerText = data.error;
            }
        });
    }


    // ---------------------------------------------------
    // REGISTER HANDLER
    // ---------------------------------------------------
    const registerBtn = document.getElementById("registerBtn");
    if (registerBtn) {
        registerBtn.addEventListener("click", async () => {

            let username = document.getElementById("regUser").value.trim();
            let password = document.getElementById("regPass").value.trim();

            let res = await fetch("/do_register", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({username, password})
            });

            let data = await res.json();

            if (data.success) {
                alert("Account created! You can now login.");
                window.location.href = "/login";
            } else {
                document.getElementById("registerError").innerText = data.error;
            }
        });
    }

});
