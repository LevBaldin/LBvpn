# Oracle proxy operations

Endpoint: `https://lebvpn.duckdns.org:443`. Ubuntu 26.04 uses `squid-openssl`.

## Network

Keep SSH rules and Oracle instance-service rules intact. Allow inbound TCP 80
and 443 in the attached Oracle Security List or NSG and the Ubuntu firewall.
Use stateful rules with source `0.0.0.0/0` and unrestricted source ports.
Port 80 is used only while Certbot serves HTTP-01 challenges; it is not a proxy.
Do not open port 3128. Keep DuckDNS pointing to the instance public IPv4.

## Installation

Install `squid-openssl haproxy certbot apache2-utils iptables-persistent`.
HAProxy terminates TLS on 443 and forwards proxy requests to Squid on loopback
3128. Origin-form POST requests to `/api/guest` go to the loopback API on 9000.
Neither internal port should be exposed in Oracle or Ubuntu firewall rules.

Install `haproxy.example.conf` as `/etc/haproxy/haproxy.cfg` and
`squid.example.conf` as `/etc/squid/squid.conf`. Preserve a root-only backup.
Create system user `lbvpn` with group `proxy`, no login shell, and home
`/var/lib/lbvpn`. This directory must be owned by `lbvpn:proxy`, mode `0750`.
Install `guest.py` as `/opt/lbvpn/guest.py` with mode `0755`, and install
`lbvpn-guest.service` under `/etc/systemd/system/`. Create the legacy password
file `/etc/squid/lbvpn-users`, owned by `root:proxy`, mode `0640`.

Issue the certificate with `certbot certonly --standalone -d lebvpn.duckdns.org`.
Install `renew-proxy-certificate` in
`/etc/letsencrypt/renewal-hooks/deploy/lbvpn` with mode `0750` and run it once.
It builds a root-only HAProxy PEM and reloads HAProxy after renewal.
Run `systemctl daemon-reload`, then enable/start `lbvpn-guest`, `squid`,
`haproxy`, and `certbot.timer`. Validate both configs before restarting.
Check renewal using `certbot renew --dry-run --run-deploy-hooks`.

## Free guest access

The public HTTPS API automatically issues a random username and 256-bit-plus
secret valid for seven days. No account or personal details are required.
Squid still rejects unauthenticated requests. The SQLite database stores only
SHA-256 hashes of high-entropy secrets, expiry times, and revocation state.
The client retains its guest key locally and reuses it until expiry.

Issuance is limited to ten keys per source IP per hour and 5,000 active keys.
HAProxy additionally limits API requests per source over one minute. The
hourly counter stores a keyed source-IP hash, not the raw IP. These limits
reduce simple abuse; they are not bandwidth quotas or distributed-abuse protection.
Existing tunnels can outlive expiry until closed; explicit revocation restarts
Squid to close them immediately.

```sh
sudo python3 /opt/lbvpn/guest.py revoke GUEST_USERNAME
```

Revocation interrupts all current proxy tunnels. A revoked anonymous client
can obtain a new key later: this is a public free service, not an identity ban.
The optional `lbvpn-user` helper still administers legacy manually issued
accounts, but the extension does not request account credentials.

## Logs and checks

URL access logs and caching are disabled. Technical logs are rotated by the
packaged logrotate policy; do not enable verbose debugging in production.
This is not a claim that the hosting provider keeps no network logs.

Check `sudo squid -k parse`, `systemctl status squid`, and certificate expiry.
Test successful HTTP/HTTPS access, unauthorized/incorrect/revoked credentials,
and denial of private IPs, metadata, IPv6 local addresses, and non-web ports.
Verify an external IP check returns the VPS public IPv4. Never put credentials
in repository files, shell arguments, or committed test fixtures.

## Rollback

Disconnect clients first. Stop/disable haproxy, lbvpn-guest, and Squid to close proxy access. Remove only
the inbound 80/443 rules added for this service, leaving SSH and Oracle rules.
Restore the root-only configuration backup made before deployment if needed.
