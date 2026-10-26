const ENDPOINT = "https://lebvpn.duckdns.org/api/guest";

export function validGuest(key, now = Date.now()) {
    return Boolean(key && /^g_[a-f0-9]{24}$/.test(key.username)
        && typeof key.password === "string" && /^[A-Za-z0-9_-]{40,64}$/.test(key.password)
        && Number.isFinite(key.expiresAt) && key.expiresAt > now + 60000);
}

export async function getGuestAccess(storage, fetcher = fetch) {
    await storage.setAccessLevel({ accessLevel: "TRUSTED_CONTEXTS" });
    const { guestAccess } = await storage.get("guestAccess");
    if (validGuest(guestAccess)) return guestAccess;
    await storage.remove("guestAccess");
    const response = await fetcher(ENDPOINT, {
        method: "POST", cache: "no-store", credentials: "omit", redirect: "error",
        signal: AbortSignal.timeout(12000)
    });
    if (response.status === 429) throw new Error("Too many new guest connections. Please try again later.");
    if (!response.ok) throw new Error("Free access is temporarily unavailable. Please try again later.");
    const key = await response.json();
    if (!validGuest(key)) throw new Error("The server returned invalid guest access.");
    const saved = { username: key.username, password: key.password, expiresAt: key.expiresAt };
    await storage.set({ guestAccess: saved });
    return saved;
}
