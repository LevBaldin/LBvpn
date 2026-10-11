# Oracle proxy operations

Endpoint: `https://lebvpn.duckdns.org:443`. Ubuntu 26.04 uses `squid-openssl`.

## Network

Keep SSH rules and Oracle instance-service rules intact. Allow inbound TCP 80
and 443 in the attached Oracle Security List or NSG and the Ubuntu firewall.
Use stateful rules with source `0.0.0.0/0` and unrestricted source ports.
Port 80 is used only while Certbot serves HTTP-01 challenges; it is not a proxy.
Do not open port 3128. Keep DuckDNS pointing to the instance public IPv4.

## Installation

Install `squid-openssl certbot apache2-utils iptables-persistent` and stop Squid
until TLS and the access policy are configured. Install `squid.example.conf`
as `/etc/squid/squid.conf`. Create `/etc/squid/lbvpn-users`, owned by
`root:proxy`, mode `0640`. Never enable unauthenticated access.

Issue the certificate using `certbot certonly --standalone -d lebvpn.duckdns.org`.
Install `renew-proxy-certificate` in
`/etc/letsencrypt/renewal-hooks/deploy/lbvpn` with mode `0750` and run it once.
Enable `squid` and `certbot.timer`; verify with `certbot renew --dry-run`.
Certificate keys remain on the server with restricted permissions.

## Users

Install `lbvpn-user` as `/usr/local/sbin/lbvpn-user` with mode `0750`.

```sh
sudo lbvpn-user add USERNAME
sudo lbvpn-user remove USERNAME
```

Passwords are entered interactively and stored as bcrypt hashes. These commands
restart Squid, closing existing tunnels so revoked credentials cannot continue
through an established session. This briefly interrupts every connected user.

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

Disconnect clients first. Stop/disable Squid to close proxy access. Remove only
the inbound 80/443 rules added for this service, leaving SSH and Oracle rules.
Restore the root-only configuration backup made before deployment if needed.
