chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (sender.id !== chrome.runtime.id || message?.target !== "probe") return;
    const url = new URL(message.url);
    if (url.origin !== "https://api.ipify.org" || !url.searchParams.has("lbvpn_check")) return;
    document.getElementById("probe").src = url.href;
    respond({ started: true });
});
