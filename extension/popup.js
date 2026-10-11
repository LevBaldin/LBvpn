(() => {
    const live = location.protocol === "chrome-extension:" && Boolean(globalThis.chrome?.runtime?.id);
    const form = document.getElementById("login-form");
    const button = document.getElementById("connect");
    const buttonLabel = document.getElementById("button-label");
    const username = document.getElementById("username");
    const password = document.getElementById("password");
    const status = document.getElementById("status");
    const description = document.getElementById("description");
    const message = document.getElementById("message");
    const retry = document.getElementById("retry");
    let state = { active: false, phase: "disconnected", error: "", ip: "" };
    let busy = false;

    if (!live) {
        document.getElementById("mode-label").textContent = "INTERACTIVE PREVIEW";
        document.getElementById("scope-note").textContent = "Demo mode — browser traffic is not protected";
        username.placeholder = "Demo only";
        password.placeholder = "Not required";
        username.required = password.required = false;
    }

    function render() {
        document.body.dataset.state = state.phase;
        status.textContent = {
            disconnected: "Disconnected", connecting: "Connecting…",
            connected: live ? "Connected" : "Connected (demo)", error: "Connection error"
        }[state.phase] || "Disconnected";
        description.textContent = state.phase === "connected"
            ? live ? `Exit IP: ${state.ip}` : "Demo session · Oracle VPS"
            : state.active ? "Proxy enabled · Oracle VPS" : "Sign in to connect your browser.";
        buttonLabel.textContent = busy ? "Please wait…" : state.active ? "Disconnect" : "Connect";
        button.disabled = busy;
        username.disabled = password.disabled = busy || state.active || !live;
        document.getElementById("credentials").hidden = state.active;
        message.textContent = state.error || "";
        retry.hidden = !state.active || state.phase !== "error";
        retry.disabled = busy;
    }

    async function send(type, fields = {}) {
        const response = await chrome.runtime.sendMessage({ type, ...fields });
        if (!response || response.error) throw new Error(response?.error || "Extension did not respond. Reload it and try again.");
        state = response.state;
    }

    async function action(type) {
        if (busy) return;
        busy = true;
        if (type === "connect") state.phase = "connecting";
        render();
        try {
            if (live) {
                const credentials = type === "connect" ? { username: username.value.trim(), password: password.value } : {};
                password.value = "";
                await send(type, credentials);
            } else if (type === "disconnect") {
                state = { active: false, phase: "disconnected", error: "", ip: "" };
            } else {
                await new Promise(resolve => setTimeout(resolve, 900));
                state = { active: true, phase: "connected", error: "", ip: "" };
            }
        } catch (error) {
            state.phase = "error";
            state.error = error.message;
        } finally {
            busy = false;
            render();
        }
    }

    form.addEventListener("submit", event => {
        event.preventDefault();
        void action(state.active ? "disconnect" : "connect");
    });
    retry.addEventListener("click", () => { void action("retry"); });
    if (live) {
        busy = true;
        chrome.storage.onChanged.addListener((changes, area) => {
            if (area === "session" && changes.connection && !busy) {
                // Ask for a redacted view; never copy credentials into UI state.
                void send("status").then(render).catch(() => {});
            }
        });
        void send("status").catch(error => {
            state.phase = "error";
            state.error = error.message;
        }).finally(() => { busy = false; render(); });
    }
    render();
})();
