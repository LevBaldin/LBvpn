# Chrome Web Store listing draft

## Name
LBVpn

## Short description
Free browser proxy access without an account.

## Detailed description
LBVpn routes supported browser web traffic through a secure connection to a proxy server. Select Connect to start; no account is required. The extension obtains a temporary guest credential automatically.

Check the connection status in the popup and select Disconnect to restore your previous browser settings. Closing the popup does not disconnect the active session.

LBVpn applies to supported browser web traffic in regular windows. It does not protect other applications, browser-internal traffic, or incognito windows. An HTTP website is not encrypted between the proxy server and the website. Availability and performance depend on the server.

## Single purpose
Route supported browser web traffic through the LBVpn proxy server on the user's request.

## Permission justifications
- proxy: Set and clear the browser proxy while connected.
- privacy: Restrict non-proxied WebRTC UDP while connected.
- storage: Store connection state and the guest credential locally.
- webRequest and webRequestAuthProvider: Respond to authentication challenges from the configured proxy only.
- host permissions (<all_urls>): Receive proxy authentication challenges for requests to websites selected by the user.
- alarms: Periodically check the connection while the service worker is active.
- offscreen: Open a verification frame to check the proxy exit IP after connecting.
- api.ipify.org content script: Read the IP check response in the verification frame.

## Before submission
- Review the privacy-policy draft and replace the contact placeholder. Publish it at an accessible URL you control, then enter that URL in the dashboard.
- Review the privacy disclosures and make them match actual server operation and provider practices.
- Upload the 128px icon and at least one real, current screenshot of the installed extension in the requested dimensions. Do not present the local demo as a live connection.
- Test on a separate device and network, and verify that the server can handle public traffic.
- Create an archive with manifest.json at its root. The release archive is generated from the current working copy and can include uncommitted edits.
- Select suitable visibility and submit only after reviewing all fields.
