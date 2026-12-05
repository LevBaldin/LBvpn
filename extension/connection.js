export const SERVER = Object.freeze({
    host: "lebvpn.duckdns.org",
    port: 443,
    ip: "92.5.5.128",
    name: "Oracle VPS"
})

export const PROXY = Object.freeze({
    mode: "fixed_servers",
    rules: {
        singleProxy: { scheme: "https", host: SERVER.host, port: SERVER.port },
        bypassList: ["<-loopback>"]
    }
})

const emptyState = () => ({ active: false, phase: "disconnected", error: "", ip: "", checkedAt: 0 })
const controlled = (setting) => setting.levelOfControl === "controlled_by_this_extension"
const available = (setting) => controlled(setting) || setting.levelOfControl === "controllable_by_this_extension"

export function matchesProxy(setting) {
    const server = setting.value?.rules?.singleProxy
    return (
        controlled(setting) &&
        setting.value?.mode === "fixed_servers" &&
        server?.scheme === "https" &&
        server.host === SERVER.host &&
        server.port === SERVER.port
    )
}

// All public operations are serialized by the service worker. Credentials never
// appear in view(), runtime responses, persistent storage, or logs.
export class Connection {
    constructor(api, fetcher = fetch) {
        this.api = api
        this.fetcher = fetcher
        this.state = emptyState()
    }

    async init() {
        const { connection } = await this.api.storage.session.get("connection")
        if (connection?.active && connection.credentials) {
            this.state = connection
            if (this.state.phase === "connecting") {
                this.state.phase = "error"
                this.state.error = "Connection check interrupted. Use Retry or Disconnect."
            }
            await this.save()
        } else {
            // Regular-window Chrome settings persist across browser restarts.
            // Remove our override when the session-only credentials are gone.
            await this.disconnect()
        }
    }

    view() {
        const { active, phase, error, ip, checkedAt } = this.state
        return { active, phase, error, ip, checkedAt, server: SERVER.name }
    }

    async save() {
        await this.api.storage.session.set({ connection: this.state })
    }

    async fail(message) {
        this.state.phase = "error"
        this.state.error = message
        this.state.ip = ""
        await this.save()
        return this.view()
    }

    async connect(username, password) {
        if (this.state.active) return this.view()
        if (
            !/^[a-zA-Z0-9_-]{1,64}$/.test(username) ||
            typeof password !== "string" ||
            !password ||
            password.length > 256 ||
            /[\r\n\0]/.test(password)
        ) {
            return this.fail("Enter a valid username and password.")
        }
        const [proxy, rtc] = await Promise.all([
            this.api.proxy.settings.get({ incognito: false }),
            this.api.privacy.network.webRTCIPHandlingPolicy.get({ incognito: false })
        ])
        if (!available(proxy) || !available(rtc)) {
            return this.fail("Another extension or browser policy controls proxy or WebRTC settings.")
        }
        this.state = { ...emptyState(), phase: "connecting", credentials: { username, password } }
        await this.api.storage.session.remove(["authRejected", "authAttempts"])
        await this.save()
        try {
            await this.api.privacy.network.webRTCIPHandlingPolicy.set({
                value: "disable_non_proxied_udp",
                scope: "regular_only"
            })
            await this.api.proxy.settings.set({ value: PROXY, scope: "regular_only" })
            this.state.active = true
            await this.save()
            return await this.verify()
        } catch {
            if (!this.state.active) {
                await this.disconnect()
                return this.fail("Could not apply browser settings. Check browser permissions.")
            }
            return this.fail("Server unavailable. Proxy remains enabled; use Retry or Disconnect.")
        }
    }

    async verify() {
        if (!this.state.active) return this.view()
        const [proxy, rtc, auth] = await Promise.all([
            this.api.proxy.settings.get({ incognito: false }),
            this.api.privacy.network.webRTCIPHandlingPolicy.get({ incognito: false }),
            this.api.storage.session.get("authRejected")
        ])
        if (!matchesProxy(proxy) || !controlled(rtc) || rtc.value !== "disable_non_proxied_udp") {
            return this.fail("Browser settings changed. Protection cannot be confirmed. Disconnect and resolve the conflict.")
        }
        if (auth.authRejected) return this.fail("Guest access expired or was revoked. Disconnect and reconnect.")
        try {
            const response = await this.fetcher(`https://api.ipify.org?format=json&nonce=${Date.now()}`, {
                cache: "no-store",
                credentials: "omit",
                redirect: "error",
                signal: AbortSignal.timeout(12000)
            })
            if (!response.ok) throw new Error("IP check failed")
            const result = await response.json()
            if (result.ip !== SERVER.ip) return this.fail("Unexpected exit IP. Connection is not verified. Disconnect to reset.")
            // Re-read after the request; a conflicting extension may have changed settings.
            const effective = await this.api.proxy.settings.get({ incognito: false })
            if (!matchesProxy(effective)) return this.fail("Proxy settings changed during verification.")
            this.state.phase = "connected"
            this.state.error = ""
            this.state.ip = result.ip
            this.state.checkedAt = Date.now()
            await this.save()
            return this.view()
        } catch {
            const { authRejected } = await this.api.storage.session.get("authRejected")
            return this.fail(
                authRejected
                    ? "Guest access expired or was revoked. Disconnect and reconnect."
                    : "Server unavailable. Proxy remains enabled; use Retry or Disconnect."
            )
        }
    }

    async disconnect() {
        // clear() removes only this extension's override, restoring prior settings.
        await this.api.proxy.settings.clear({ scope: "regular_only" })
        await this.api.privacy.network.webRTCIPHandlingPolicy.clear({ scope: "regular_only" })
        await this.api.storage.session.remove(["connection", "authRejected", "authAttempts"])
        this.state = emptyState()
        await this.save()
        return this.view()
    }
}

export function isOurChallenge(details) {
    return (
        details.isProxy === true &&
        details.scheme === "basic" &&
        details.realm === "LBVpn" &&
        [SERVER.host, SERVER.ip].includes(details.challenger?.host?.toLowerCase()) &&
        details.challenger?.port === SERVER.port
    )
}
