import test from "node:test";
import assert from "node:assert/strict";
import { Connection, SERVER, PROXY, isOurChallenge } from "../extension/connection.js";

function setup(fetcher = async () => ({ ok: true, json: async () => ({ ip: SERVER.ip }) })) {
    const data = {};
    function setting() {
        return {
            value: { levelOfControl: "controllable_by_this_extension", value: {} },
            async get() { return structuredClone(this.value); },
            async set({ value }) { this.value = { levelOfControl: "controlled_by_this_extension", value }; },
            async clear() { this.value = { levelOfControl: "controllable_by_this_extension", value: {} }; }
        };
    }
    const api = {
        proxy: { settings: setting() },
        privacy: { network: { webRTCIPHandlingPolicy: setting() } },
        storage: { session: {
            async get() { return structuredClone(data); },
            async set(values) { Object.assign(data, structuredClone(values)); },
            async remove(keys) { for (const key of Array.isArray(keys) ? keys : [keys]) delete data[key]; }
        } }
    };
    return { api, data, client: new Connection(api, fetcher) };
}

test("connect verifies the server IP and keeps credentials out of the public view", async () => {
    const { client, api, data } = setup();
    await client.init();
    const state = await client.connect("test-user", "test-only-password");
    assert.equal(state.phase, "connected");
    assert.equal(state.ip, SERVER.ip);
    assert.equal(JSON.stringify(state).includes("password"), false);
    assert.deepEqual(api.proxy.settings.value.value, PROXY);
    assert.equal(data.connection.credentials.username, "test-user");
});

test("network failure retains proxy instead of falling back to direct", async () => {
    const { client, api } = setup(async () => { throw new Error("offline"); });
    const state = await client.connect("test-user", "test-only-password");
    assert.equal(state.phase, "error");
    assert.equal(state.active, true);
    assert.deepEqual(api.proxy.settings.value.value, PROXY);
});

test("wrong exit IP never becomes connected", async () => {
    const { client } = setup(async () => ({ ok: true, json: async () => ({ ip: "198.51.100.10" }) }));
    assert.equal((await client.connect("test-user", "test-only-password")).phase, "error");
});

test("disconnect removes overrides and credentials", async () => {
    const { client, api, data } = setup();
    await client.connect("test-user", "test-only-password");
    await client.disconnect();
    assert.equal(data.connection.credentials, undefined);
    assert.equal(api.proxy.settings.value.levelOfControl, "controllable_by_this_extension");
    assert.equal(api.privacy.network.webRTCIPHandlingPolicy.value.levelOfControl, "controllable_by_this_extension");
});

test("worker restart restores an existing session", async () => {
    const { client, api } = setup();
    await client.connect("test-user", "test-only-password");
    const restored = new Connection(api);
    await restored.init();
    assert.equal(restored.view().active, true);
    assert.equal(restored.state.credentials.username, "test-user");
});

test("new browser session clears persisted overrides without retaining a password", async () => {
    const { client, api, data } = setup();
    await client.connect("test-user", "test-only-password");
    delete data.connection;
    const restored = new Connection(api);
    await restored.init();
    assert.equal(restored.view().phase, "disconnected");
    assert.equal(api.proxy.settings.value.levelOfControl, "controllable_by_this_extension");
});

test("policy conflicts do not overwrite managed settings", async () => {
    const { client, api } = setup();
    api.proxy.settings.value.levelOfControl = "not_controllable";
    assert.equal((await client.connect("test-user", "test-only-password")).active, false);
    assert.equal(api.proxy.settings.value.levelOfControl, "not_controllable");
});

test("authentication rejection stops subsequent verification requests", async () => {
    const { client, data } = setup();
    await client.connect("test-user", "test-only-password");
    data.authRejected = true;
    client.fetcher = () => { throw new Error("Must not fetch"); };
    assert.match((await client.verify()).error, /Credentials rejected/);
});

test("only the expected proxy challenge can receive credentials", () => {
    const good = { isProxy: true, scheme: "basic", realm: "LBVpn", challenger: { host: SERVER.host, port: 443 } };
    assert.equal(isOurChallenge(good), true);
    assert.equal(isOurChallenge({ ...good, isProxy: false }), false);
    assert.equal(isOurChallenge({ ...good, challenger: { host: "example.com", port: 443 } }), false);
    assert.equal(isOurChallenge({ ...good, challenger: { host: SERVER.host, port: 80 } }), false);
    assert.equal(isOurChallenge({ ...good, realm: "Another proxy" }), false);
});

test("invalid usernames and missing passwords cannot enable a proxy", async () => {
    const { client, api } = setup();
    assert.equal((await client.connect("bad:name", "password")).active, false);
    assert.equal((await client.connect("valid", "")).active, false);
    assert.equal(api.proxy.settings.value.levelOfControl, "controllable_by_this_extension");
});
