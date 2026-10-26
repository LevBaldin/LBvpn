# LBVpn

A Chrome / Edge extension for authenticated TLS proxy access to supported browser web traffic.

## Connect

1. Load the `extension` folder at `chrome://extensions` or `edge://extensions` with **Developer mode > Load unpacked**.
2. After code changes, reload the extension on that page and reopen its popup.
3. Select **Connect**. A free guest key is issued automatically; no account or registration is required.
4. **Connected** appears only after an HTTPS exit-IP check succeeds through the proxy.
5. **Disconnect** removes this extension's proxy/WebRTC overrides and session credentials.

The configured endpoint is `lebvpn.duckdns.org:443` with expected exit IPv4 `92.5.5.128`.
The server must have a trusted certificate, valid credentials, and reachable port 443.
The extension is not published to a store yet.

## Behavior and boundaries

- Closing the popup does not disconnect. State and credentials survive service-worker suspension in `chrome.storage.session`.
- Fully quitting the browser clears the session credentials. On next startup the worker removes the previous regular-window overrides; select Connect again. Chromium has no session-only proxy scope for regular windows, so requests may be temporarily blocked until startup cleanup finishes. Closing the last window is not a full exit if background browser processes remain running.
- Server/authentication failures retain the proxy settings. Select **Retry connection** or **Disconnect**; no automatic direct fallback is configured.
- A conflicting extension or managed browser policy can override settings. LBVpn reports the conflict and cannot guarantee routing when it no longer controls the browser.
- WebRTC non-proxied UDP is restricted while connected. Settings are restored by removing this extension's overrides, not by replacing other extensions' settings.
- This is a browser proxy, not a device VPN or a system-wide kill switch. Browser-internal traffic, other applications, and incognito windows are outside this version's scope. Incognito support is disabled.
- HTTP website content remains unencrypted between the VPS and the destination. HTTPS website content is not intercepted by the proxy.
- Successful connection and periodic health checks use `https://api.ipify.org`. The service sees the proxy exit address. Check timestamps and IPs are session-only.
- A random guest key is stored for seven days in local extension storage restricted to trusted extension contexts. It is not synced. Disconnect clears active session credentials but retains this key for reuse. Credentials are never sent to website authentication challenges. Chromium may keep HTTP authentication in its own in-memory network session cache. Server-side account revocation is the authority for denying further access.

## Local preview

Open `preview.html` directly in a browser. It embeds the same UI and clearly labels itself as a demo. No real connection is made in the preview. Refresh after edits.

## Development

No build step is required. JavaScript modules are used only by the background service worker.

```sh
node --test tests/*.test.mjs
python -m unittest discover -s tests -p test_guest.py
node tests/browser-smoke.mjs
```

The browser smoke test needs Node 22+ and a browser supporting unpacked extensions in headless mode. It uses a fresh temporary profile, never your normal browser profile. On Windows it defaults to Microsoft Edge. Set `LBVPN_BROWSER` to another compatible executable when needed.

The smoke test obtains guest access from the live server and checks connection, popup reopening, worker suspension, disconnection, and full browser restart. It requires internet access.

Server configuration, account administration, certificates, and rollback are documented in [server/README.md](server/README.md).

## Permissions

`proxy` manages regular-window routing; `privacy` controls WebRTC; `storage` holds session state and the reusable guest key; `alarms` performs health checks. `webRequest`, `webRequestAuthProvider`, and all-host access are required to answer proxy-authentication challenges for requested websites. `offscreen` hosts the exit-IP verification frame. A content script runs only on api.ipify.org to return that check result; it does not run on other websites.

## Typography and cursor

BioRhyme is bundled locally from [Google Fonts](https://github.com/google/fonts/tree/main/ofl/biorhyme) under the SIL Open Font License in `extension/fonts/OFL.txt`. The monochrome cursor is local and respects reduced-motion preferences. There are no remote font or cursor requests.

## Repository workflow

Development happens on `dev`; `main` is updated only on request. Each completed feature or fix receives a separate local commit. All repository content, comments, commit messages, and pull request descriptions are written in English.

Never commit private keys, passwords, or active credential files.
