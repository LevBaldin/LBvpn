import { Connection, isOurChallenge } from "./connection.js";

const connection = new Connection(chrome);
const ready = connection.init();
let operations = ready.catch(() => {});
let authentication = Promise.resolve();
function serialize(action) {
    const result = operations.then(action);
    operations = result.catch(() => {});
    return result;
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html")) return;
    if (!["status", "connect", "disconnect", "retry"].includes(message?.type)) return;
    serialize(async () => {
        await ready;
        if (message.type === "connect") return connection.connect(message.username, message.password);
        if (message.type === "disconnect") return connection.disconnect();
        if (message.type === "retry") return connection.verify();
        return connection.view();
    }).then(state => respond({ state }), () => respond({ error: "Could not update browser settings. Try again." }));
    return true;
});

chrome.webRequest.onAuthRequired.addListener((details, callback) => {
    if (!isOurChallenge(details)) { callback({}); return; }
    // A separate queue avoids deadlocking the connection check while it awaits auth.
    authentication = authentication.catch(() => {}).then(async () => {
        await ready;
        const { connection: current, authAttempts = {}, authRejected } = await chrome.storage.session.get([
            "connection", "authAttempts", "authRejected"
        ]);
        if (!current?.credentials || authRejected) { callback({ cancel: true }); return; }
        if (authAttempts[details.requestId]) {
            await chrome.storage.session.set({ authRejected: true });
            callback({ cancel: true });
            void serialize(() => connection.fail("Credentials rejected. Disconnect and sign in again."));
            return;
        }
        authAttempts[details.requestId] = true;
        await chrome.storage.session.set({ authAttempts });
        callback({ authCredentials: current.credentials });
    }).catch(() => callback({ cancel: true }));
}, { urls: ["<all_urls>"] }, ["asyncBlocking"]);

function finishAuth(details) {
    authentication = authentication.catch(() => {}).then(async () => {
        const { authAttempts = {} } = await chrome.storage.session.get("authAttempts");
        if (authAttempts[details.requestId]) {
            delete authAttempts[details.requestId];
            await chrome.storage.session.set({ authAttempts });
        }
    });
}
chrome.webRequest.onCompleted.addListener(finishAuth, { urls: ["<all_urls>"] });
chrome.webRequest.onErrorOccurred.addListener(finishAuth, { urls: ["<all_urls>"] });
chrome.proxy.onProxyError.addListener(() => {
    void serialize(async () => {
        if (connection.state.active) await connection.fail("Proxy connection failed. Use Retry or Disconnect.");
    });
});
function settingsChanged() {
    void serialize(async () => {
        if (connection.state.active) await connection.verify();
    });
}
chrome.proxy.settings.onChange.addListener(settingsChanged);
chrome.privacy.network.webRTCIPHandlingPolicy.onChange.addListener(settingsChanged);
chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === "verify-connection") void serialize(() => connection.verify());
});
chrome.runtime.onStartup.addListener(() => { void ready; });
chrome.runtime.onInstalled.addListener(() => { void ready; });
void ready.then(() => chrome.alarms.create("verify-connection", { periodInMinutes: 1 })).catch(() => {});
