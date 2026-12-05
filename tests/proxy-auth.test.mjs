import test from "node:test"
import assert from "node:assert/strict"
import { registerProxyAuthentication } from "../extension/proxy-auth.js"
import { SERVER } from "../extension/connection.js"

test("proxy authentication isolates credentials and rejects repeated challenges", async () => {
    const handlers = {}
    const event = (name) => ({ addListener(listener) { handlers[name] = listener } })
    const data = { connection: { credentials: { username: "test", password: "secret" } } }
    let removed = false
    let rejection
    const api = {
        webRequest: { onAuthRequired: event("auth"), onCompleted: event("completed"), onErrorOccurred: event("error") },
        storage: {
            session: {
                async get() { return structuredClone(data) },
                async set(values) { Object.assign(data, structuredClone(values)) }
            },
            local: { async remove() { removed = true } }
        }
    }
    registerProxyAuthentication(api, Promise.resolve(), (message) => { rejection = message })
    const challenge = { requestId: "1", isProxy: true, scheme: "basic", realm: "LBVpn", challenger: { host: SERVER.host, port: SERVER.port } }
    const authenticate = (details) => new Promise((resolve) => handlers.auth(details, resolve))
    assert.deepEqual(await authenticate({ ...challenge, isProxy: false }), {})
    assert.deepEqual(await authenticate(challenge), { authCredentials: data.connection.credentials })
    assert.deepEqual(await authenticate(challenge), { cancel: true })
    assert.equal(data.authRejected, true)
    assert.equal(removed, true)
    assert.match(rejection, /revoked/)
    assert.deepEqual(await authenticate({ ...challenge, requestId: "2" }), { cancel: true })
})
