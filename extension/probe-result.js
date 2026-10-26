// Runs only in the public IP-check document, never in ordinary user websites.
(() => {
    const nonce = new URL(location.href).searchParams.get("lbvpn_check");
    if (!nonce) return;
    const match = document.body?.textContent.match(/"ip"\s*:\s*"([^"]+)"/);
    if (match) void chrome.runtime.sendMessage({ type: "probe-result", nonce, ip: match[1] }).catch(() => {});
})();
