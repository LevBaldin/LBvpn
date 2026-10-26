import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const browser = process.env.LBVPN_BROWSER || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const restartProfile = process.env.LBVPN_RESTART_PROFILE;
if (restartProfile) {
    assert.equal(path.dirname(path.resolve(restartProfile)), path.resolve(os.tmpdir()));
    assert.ok(path.basename(restartProfile).startsWith("lbvpn-client-check-"));
}
const profile = restartProfile || fs.mkdtempSync(path.join(os.tmpdir(), "lbvpn-client-check-"));
// A terminated Chromium instance leaves its old debugger endpoint behind.
if (restartProfile) fs.rmSync(path.join(profile, "DevToolsActivePort"), { force: true });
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
    assert.equal(await evaluate('Boolean(document.getElementById("username"))'), false);
    await evaluate("document.fonts.ready.then(() => true)");
    assert.ok(await evaluate("document.body.scrollHeight <= 600"), "Popup must fit");
    console.log("PASS: real extension starts, no account fields, popup fits.");

    if (!restartProfile) {
        const credentials = {};
        const response = await evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type: "connect", ...credentials })})`);
        assert.equal(response.state?.phase, "connected", JSON.stringify(response));
        assert.equal(response.state?.ip, "92.5.5.128");
        assert.equal(JSON.stringify(response).includes("password"), false);
        const settings = await evaluate('chrome.proxy.settings.get({incognito:false})');
        assert.equal(settings.value.rules.singleProxy.scheme, "https");
        await cmd("Page.reload");
        await pause(500);
        assert.equal((await evaluate('chrome.runtime.sendMessage({type:"status"})')).state.phase, "connected");
        console.log("PASS: authenticated connection, exit IP, redacted state, reopened popup.");
        await send("Target.closeTarget", { targetId: worker.targetId });
        await pause(300);
        assert.equal((await evaluate('chrome.runtime.sendMessage({type:"status"})')).state.active, true);
        assert.equal((await evaluate('chrome.runtime.sendMessage({type:"retry"})')).state.phase, "connected");
        console.log("PASS: stopped service worker restores the session and can reverify the connection.");
        const disconnected = await evaluate('chrome.runtime.sendMessage({type:"disconnect"})');
        assert.equal(disconnected.state.phase, "disconnected");
        assert.equal(await evaluate('chrome.storage.session.get("connection").then(x=>Boolean(x.connection.credentials))'), false);
        console.log("PASS: disconnect clears session credentials.");
        const reconnected = await evaluate(`chrome.runtime.sendMessage(${JSON.stringify({ type: "connect", ...credentials })})`);
        assert.equal(reconnected.state?.phase, "connected");
    } else if (restartProfile) {
        assert.equal(await evaluate('chrome.storage.session.get("connection").then(x=>Boolean(x.connection.credentials))'), false);
        assert.notEqual((await evaluate('chrome.proxy.settings.get({incognito:false})')).levelOfControl, "controlled_by_this_extension");
        assert.notEqual((await evaluate('chrome.privacy.network.webRTCIPHandlingPolicy.get({incognito:false})')).levelOfControl, "controlled_by_this_extension");
        console.log("PASS: full browser restart removes credentials and restores proxy/WebRTC settings.");
    }
    await pause(200);
    const screenshot = await cmd("Page.captureScreenshot", { format: "png" });
    const output = path.join(os.tmpdir(), "lbvpn-client-check.png");
    fs.writeFileSync(output, Buffer.from(screenshot.data, "base64"));
    console.log(`Screenshot: ${output}`);
    await send("Browser.close");
    if (!restartProfile) {
        await pause(1000);
        const restarted = spawn(process.execPath, [fileURLToPath(import.meta.url)], {
            env: { ...process.env, LBVPN_RESTART_PROFILE: profile, LBVPN_TEST_CREDENTIALS: "" },
            windowsHide: true, stdio: "inherit"
        });
        const exitCode = await new Promise(resolve => restarted.on("exit", resolve));
        assert.equal(exitCode, 0, "Full browser restart check must pass");
    }
} finally {
    socket?.close();
    child.kill();
}
