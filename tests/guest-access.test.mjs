import fs from "node:fs/promises";
import test from "node:test";
import assert from "node:assert/strict";
const source = await fs.readFile(new URL("../extension/guest-access.js", import.meta.url), "utf8");
const { getGuestAccess } = await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
function storage(key) {
    return { key, async setAccessLevel(value) { assert.equal(value.accessLevel, "TRUSTED_CONTEXTS"); },
        async get() { return { guestAccess: this.key }; }, async remove() { this.key = undefined; },
        async set(value) { this.key = value.guestAccess; } };
}
const key = () => ({ username: "g_" + "a".repeat(24), password: "x".repeat(43), expiresAt: Date.now() + 86400000 });
test("reuses valid guest access without issuing another key", async () => {
    const cached = key();
    assert.equal(await getGuestAccess(storage(cached), () => { throw Error("Unexpected request"); }), cached);
});
test("replaces expired access and drops unrelated server fields", async () => {
    const db = storage({ ...key(), expiresAt: 0 });
    const fresh = key();
    await getGuestAccess(db, async () => ({ ok: true, json: async () => ({ ...fresh, extra: "discard" }) }));
    assert.deepEqual(db.key, fresh);
});
test("rate limits and malformed responses do not persist credentials", async () => {
    const db = storage();
    await assert.rejects(getGuestAccess(db, async () => ({ status: 429 })), /Too many/);
    await assert.rejects(getGuestAccess(db, async () => ({ ok: true, json: async () => ({ password: "bad" }) })), /invalid guest/);
    assert.equal(db.key, undefined);
});
