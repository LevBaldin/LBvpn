# LBVpn Privacy Policy

Last updated: December 5, 2026

LBVpn routes supported browser web traffic through a proxy server operated by the LBVpn publisher. You can use the extension without creating an account.

When you connect, the extension requests a randomly generated guest username and secret. The extension saves these locally, without browser sync, for reuse until they expire, normally after seven days. Active connection information is stored for the browser session. Disconnect removes active session credentials; the reusable guest credential remains until it expires or is removed. Removing the extension deletes its local extension storage.

The proxy server receives your source IP address and the information needed to relay your requests, which can include destination hostnames and ports. HTTPS content is protected by the destination site's HTTPS connection; HTTP content is not encrypted between the proxy and the destination. The proxy is configured not to keep URL access logs. Hosting and network providers may process connection data and maintain their own records.

To limit guest-key issuance, the service stores a keyed hash of the source IP and issuance time, with records removed during subsequent issuance after one hour. The service stores guest usernames, secret hashes, expiration times, and revocation status; expired entries are removed during subsequent issuance. Technical service logs may be retained according to the server's log rotation settings.

To check the connection, the extension requests an IP address from api.ipify.org. That provider receives the proxy exit IP and processes the request under its own policies. The extension does not send the guest secret to websites; it supplies it only in response to a challenge from the configured proxy.

The service uses an Oracle-hosted server and DuckDNS for domain resolution. Their network and infrastructure services may process technical information as needed to provide those services.

The extension changes browser proxy and WebRTC settings while connected. It does not cover other applications, incognito windows, or all browser-internal traffic. Connection errors can leave the proxy enabled until you select Disconnect.

For privacy questions, contact the project through [GitHub issues](https://github.com/LevBaldin/LBvpn/issues). Issues are public; do not include personal or sensitive information. For requests involving private information, ask for a private contact method without posting the information publicly.
