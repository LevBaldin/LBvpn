import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = process.env.LBVPN_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "lbvpn-client-check-"));
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const child = spawn(browser, ["--headless", "--disable-gpu", "--no-first-run",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, `--load-extension=${root}/extension`],
{ windowsHide: true, stdio: "ignore" });
let socket;
try {
    const portFile = path.join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !fs.existsSync(portFile); i++) await pause(100);
    const [port, endpoint] = fs.readFileSync(portFile, "utf8").trim().split(/\r?\n/);
    socket = new WebSocket(`ws://127.0.0.1:${port}${endpoint}`);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const pending = new Map();
    socket.onmessage = event => {
        const message = JSON.parse(event.data);
        const request = pending.get(message.id);
        if (!request) return;
        pending.delete(message.id);
        clearTimeout(request.timeout);
        message.error ? request.reject(new Error(JSON.stringify(message.error))) : request.resolve(message.result);
    };
    function send(method, params = {}, sessionId) {
        return new Promise((resolve, reject) => {
            const requestId = ++id;
            const timeout = setTimeout(() => { pending.delete(requestId); reject(new Error(`Timeout: ${method}`)); }, 45000);
            pending.set(requestId, { resolve, reject, timeout });
            socket.send(JSON.stringify({ id: requestId, method, params, ...(sessionId ? { sessionId } : {}) }));
        });
    }
    let worker;
    for (let i = 0; i < 50 && !worker; i++) {
        const { targetInfos } = await send("Target.getTargets");
        worker = targetInfos.find(target => target.type === "service_worker" && target.url.endsWith("/background.js"));
        if (!worker) await pause(100);
    }
    assert.ok(worker, "Extension service worker must load");
    const popupURL = new URL("popup.html", worker.url).href;
    const { targetId } = await send("Target.createTarget", { url: popupURL });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const cmd = (method, params) => send(method, params, sessionId);
    async function evaluate(expression) {
        const result = await cmd("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
        if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
        return result.result.value;
    }
    await cmd("Page.enable");
    await cmd("Emulation.setDeviceMetricsOverride", { width: 360, height: 600, deviceScaleFactor: 1, mobile: false });
    await pause(500);
    const initial = await evaluate('chrome.runtime.sendMessage({type:"status"})');
    assert.equal(initial.state?.phase, "disconnected", JSON.stringify(initial));
    assert.equal(await evaluate('document.getElementById("username").disabled'), false);
    await evaluate("document.fonts.ready.then(() => true)");
    assert.ok(await evaluate("document.body.scrollHeight <= 600"), "Popup must fit");
    console.log("PASS: real extension starts, login is available, popup fits.");

    if (process.env.LBVPN_TEST_CREDENTIALS) {
        const credentials = JSON.parse(fs.readFileSync(process.env.LBVPN_TEST_CREDENTIALS, "utf8"));
        const response = await evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type: "connect", ...credentials })})`);
        assert.equal(response.state?.phase, "connected", JSON.stringify(response));
        assert.equal(response.state?.ip, "92.5.5.128");
        assert.equal(JSON.stringify(response).includes(credentials.password), false);
        const settings = await evaluate('chrome.proxy.settings.get({incognito:false})');
        assert.equal(settings.value.rules.singleProxy.scheme, "https");
        await cmd("Page.reload");
        await pause(500);
        assert.equal((await evaluate('chrome.runtime.sendMessage({type:"status"})')).state.phase, "connected");
        console.log("PASS: authenticated connection, exit IP, redacted state, reopened popup.");
        const disconnected = await evaluate('chrome.runtime.sendMessage({type:"disconnect"})');
        assert.equal(disconnected.state.phase, "disconnected");
        assert.equal(await evaluate('chrome.storage.session.get("connection").then(x=>Boolean(x.connection.credentials))'), false);
        console.log("PASS: disconnect clears session credentials.");
    } else {
        const response = await evaluate('chrome.runtime.sendMessage({type:"connect",username:"invalid:name",password:"test"})');
        assert.equal(response.state?.active, false);
        await evaluate('chrome.runtime.sendMessage({type:"disconnect"})');
        const unavailable = await evaluate('chrome.runtime.sendMessage({type:"connect",username:"lbvpn-invalid-test",password:"invalid-test-only"})');
        assert.equal(unavailable.state?.phase, "error", JSON.stringify(unavailable));
        assert.equal(unavailable.state?.active, true, JSON.stringify(unavailable));
        const settings = await evaluate('chrome.proxy.settings.get({incognito:false})');
        assert.equal(settings.value.rules.singleProxy.scheme, "https");
        const rtc = await evaluate('chrome.privacy.network.webRTCIPHandlingPolicy.get({incognito:false})');
        assert.equal(rtc.value, "disable_non_proxied_udp");
        assert.ok(await evaluate('document.body.scrollHeight <= 600'), "Error state must fit");
        await evaluate('chrome.runtime.sendMessage({type:"disconnect"})');
        const cleared = await evaluate('chrome.proxy.settings.get({incognito:false})');
        assert.notEqual(cleared.levelOfControl, "controlled_by_this_extension");
        console.log("PASS: invalid input, real proxy/WebRTC settings, connection error retains proxy, disconnect restores settings.");
    }
    await pause(200);
    const screenshot = await cmd("Page.captureScreenshot", { format: "png" });
    const output = path.join(os.tmpdir(), "lbvpn-client-check.png");
    fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
    console.log(`Screenshot: ${output}`);
    await send("Browser.close");
} finally {
    socket?.close();
    child.kill();
}
