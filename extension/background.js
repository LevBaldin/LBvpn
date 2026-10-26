import { getGuestAccess } from "./guest-access.js"
import { Connection, isOurChallenge } from "./connection.js"

let pendingProbe
async function verifyThroughFrame() {
    // Chromium does not reliably deliver proxy auth challenges for worker fetches.
    // Use a browser subframe so authentication follows the normal page path.
    const nonce = crypto.randomUUID()
    let timeout
    const result = new Promise((resolve, reject) => {
        pendingProbe = { nonce, resolve, reject }
        timeout = setTimeout(() => reject(new Error("Proxy verification timed out")), 12000)
    })
    // Observe rejection immediately, even if document creation is still pending.
    result.catch(() => {})
    try {
        if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument()
        await chrome.offscreen.createDocument({
            url: "probe.html",
            reasons: ["IFRAME_SCRIPTING"],
            justification: "Verify the proxy exit IP through an authenticated browser request."
        })
        await chrome.runtime.sendMessage({ target: "probe", url: `https://api.ipify.org?format=json&lbvpn_check=${nonce}` })
        const ip = await result
        return { ok: true, json: async () => ({ ip }) }
    } finally {
        clearTimeout(timeout)
        pendingProbe = undefined
        if (await chrome.offscreen.hasDocument()) await chrome.offscreen.closeDocument()
    }
}

const connection = new Connection(chrome, verifyThroughFrame)
const ready = connection.init()
let operations = ready.catch(() => {})
let authentication = Promise.resolve()
function serialize(action) {
    const result = operations.then(action)
    operations = result.catch(() => {})
    return result
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === "probe-result" && sender.id === chrome.runtime.id && pendingProbe) {
        const url = new URL(sender.url || "https://invalid.invalid")
        if (
            url.origin === "https://api.ipify.org" &&
            url.searchParams.get("lbvpn_check") === pendingProbe.nonce &&
            message.nonce === pendingProbe.nonce &&
            typeof message.ip === "string"
        ) {
            pendingProbe.resolve(message.ip)
            respond({ received: true })
        }
        return
    }
    if (sender.id !== chrome.runtime.id || sender.url !== chrome.runtime.getURL("popup.html")) return
    if (!["status", "connect", "disconnect", "retry"].includes(message?.type)) return
    serialize(async () => {
        await ready
        if (message.type === "connect") {
            if (connection.state.active) return connection.view()
            try {
                const key = await getGuestAccess(chrome.storage.local)
                return await connection.connect(key.username, key.password)
            } catch (error) {
                return connection.fail(error.name === "TypeError" ? "Free access server is unavailable. Try again later." : error.message)
            }
        }
        if (message.type === "disconnect") return connection.disconnect()
        if (message.type === "retry") return connection.verify()
        return connection.view()
    }).then(
        (state) => respond({ state }),
        () => respond({ error: "Could not update browser settings. Try again." })
    )
    return true
})

chrome.webRequest.onAuthRequired.addListener(
    (details, callback) => {
        if (!isOurChallenge(details)) {
            callback({})
            return
        }
        // A separate queue avoids deadlocking the connection check while it awaits auth.
        authentication = authentication
            .catch(() => {})
            .then(async () => {
                await ready
                const {
                    connection: current,
                    authAttempts = {},
                    authRejected
                } = await chrome.storage.session.get(["connection", "authAttempts", "authRejected"])
                if (!current?.credentials || authRejected) {
                    callback({ cancel: true })
                    return
                }
                if (authAttempts[details.requestId]) {
                    await chrome.storage.session.set({ authRejected: true })
                    await chrome.storage.local.remove("guestAccess")
                    callback({ cancel: true })
                    void serialize(() => connection.fail("Guest access expired or was revoked. Disconnect and reconnect."))
                    return
                }
                authAttempts[details.requestId] = true
                await chrome.storage.session.set({ authAttempts })
                callback({ authCredentials: current.credentials })
            })
            .catch(() => callback({ cancel: true }))
    },
    { urls: ["<all_urls>"] },
    ["asyncBlocking"]
)

function finishAuth(details) {
    authentication = authentication
        .catch(() => {})
        .then(async () => {
            const { authAttempts = {} } = await chrome.storage.session.get("authAttempts")
            if (authAttempts[details.requestId]) {
                delete authAttempts[details.requestId]
                await chrome.storage.session.set({ authAttempts })
            }
        })
}
chrome.webRequest.onCompleted.addListener(finishAuth, { urls: ["<all_urls>"] })
chrome.webRequest.onErrorOccurred.addListener(finishAuth, { urls: ["<all_urls>"] })
chrome.proxy.onProxyError.addListener(() => {
    void serialize(async () => {
        if (connection.state.active) await connection.fail("Proxy connection failed. Use Retry or Disconnect.")
    })
})
function settingsChanged() {
    void serialize(async () => {
        if (connection.state.active) await connection.verify()
    })
}
chrome.proxy.settings.onChange.addListener(settingsChanged)
chrome.privacy.network.webRTCIPHandlingPolicy.onChange.addListener(settingsChanged)
chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "verify-connection") void serialize(() => connection.verify())
})
chrome.runtime.onStartup.addListener(() => {
    void ready
})
chrome.runtime.onInstalled.addListener(() => {
    void ready
})
void ready.then(() => chrome.alarms.create("verify-connection", { periodInMinutes: 1 })).catch(() => {})
