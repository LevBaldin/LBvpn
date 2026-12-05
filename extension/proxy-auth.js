import { isOurChallenge } from "./connection.js"

// Authentication must use its own queue: connection verification waits for it.
export function registerProxyAuthentication(api, ready, onRejected) {
    let authentication = Promise.resolve()

    api.webRequest.onAuthRequired.addListener((details, callback) => {
        if (!isOurChallenge(details)) {
            callback({})
            return
        }
        authentication = authentication.catch(() => {}).then(async () => {
            await ready
            const { connection, authAttempts = {}, authRejected } = await api.storage.session.get([
                "connection", "authAttempts", "authRejected"
            ])
            if (!connection?.credentials || authRejected) {
                callback({ cancel: true })
                return
            }
            if (authAttempts[details.requestId]) {
                await api.storage.session.set({ authRejected: true })
                await api.storage.local.remove("guestAccess")
                callback({ cancel: true })
                onRejected("Guest access expired or was revoked. Disconnect and reconnect.")
                return
            }
            authAttempts[details.requestId] = true
            await api.storage.session.set({ authAttempts })
            callback({ authCredentials: connection.credentials })
        }).catch(() => callback({ cancel: true }))
    }, { urls: ["<all_urls>"] }, ["asyncBlocking"])

    function finishAuth(details) {
        authentication = authentication.catch(() => {}).then(async () => {
            const { authAttempts = {} } = await api.storage.session.get("authAttempts")
            if (authAttempts[details.requestId]) {
                delete authAttempts[details.requestId]
                await api.storage.session.set({ authAttempts })
            }
        })
    }
    api.webRequest.onCompleted.addListener(finishAuth, { urls: ["<all_urls>"] })
    api.webRequest.onErrorOccurred.addListener(finishAuth, { urls: ["<all_urls>"] })
}
