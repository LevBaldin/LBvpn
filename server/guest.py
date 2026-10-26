#!/usr/bin/env python3
"""Anonymous device access, with bounded issuance and hashed bearer secrets."""
import hashlib
from contextlib import contextmanager
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import subprocess
import sys
import time
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.parse import unquote

ROOT = Path(os.environ.get("LBVPN_STATE", "/var/lib/lbvpn"))
TTL = 7 * 24 * 3600


@contextmanager
def database(readonly=False):
    connection = sqlite3.connect(f"file:{ROOT / 'guests.db'}?mode=ro", uri=True, timeout=5) if readonly else sqlite3.connect(ROOT / "guests.db", timeout=5)
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def initialize():
    ROOT.mkdir(parents=True, exist_ok=True)
    key = ROOT / "rate-key"
    if not key.exists():
        key.write_bytes(secrets.token_bytes(32))
        key.chmod(0o600)
    with database() as db:
        db.execute("CREATE TABLE IF NOT EXISTS guests (username TEXT PRIMARY KEY, digest TEXT NOT NULL, expires INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0)")
        db.execute("CREATE TABLE IF NOT EXISTS issuance (source TEXT NOT NULL, created INTEGER NOT NULL)")
        db.execute("CREATE INDEX IF NOT EXISTS issuance_source ON issuance(source, created)")


def issue(source):
    now = int(time.time())
    source_hash = hmac.new((ROOT / "rate-key").read_bytes(), source.encode(), hashlib.sha256).hexdigest()
    with database() as db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM issuance WHERE created < ?", (now - 3600,))
        db.execute("DELETE FROM guests WHERE expires < ?", (now,))
        count = db.execute("SELECT count(*) FROM issuance WHERE source = ?", (source_hash,)).fetchone()[0]
        if count >= 10:
            return 429, {"error": "Too many new guest keys. Try again later."}
        if db.execute("SELECT count(*) FROM guests").fetchone()[0] >= 5000:
            return 503, {"error": "Free service capacity reached. Try again later."}
        username, password = "g_" + secrets.token_hex(12), secrets.token_urlsafe(32)
        expires = now + TTL
        db.execute("INSERT INTO guests(username,digest,expires) VALUES(?,?,?)", (username, hashlib.sha256(password.encode()).hexdigest(), expires))
        db.execute("INSERT INTO issuance VALUES(?,?)", (source_hash, now))
    return 201, {"username": username, "password": password, "expiresAt": expires * 1000}


def authenticate(username, password):
    if not re.fullmatch(r"g_[a-f0-9]{24}", username) or len(password) > 256:
        return False
    with database(readonly=True) as db:
        row = db.execute("SELECT digest,expires,revoked FROM guests WHERE username=?", (username,)).fetchone()
    return bool(row and not row[2] and row[1] > time.time() and hmac.compare_digest(row[0], hashlib.sha256(password.encode()).hexdigest()))


class Handler(BaseHTTPRequestHandler):
    server_version = "LBVpn"

    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def log_message(self, *_args):
        pass

    def reply(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        if status == 429:
            self.send_header("Retry-After", "3600")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        if self.path != "/api/guest":
            return self.reply(404, {"error": "Not found"})
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size > 1024 or size < 0 or self.headers.get("Transfer-Encoding"):
                return self.reply(400, {"error": "Invalid request"})
            if size:
                self.rfile.read(size)
            # HAProxy overwrites this header; this service binds only to loopback.
            source = self.headers.get("X-LBVpn-Source")
            if not source:
                return self.reply(400, {"error": "Missing source"})
            status, payload = issue(source)
            self.reply(status, payload)
        except (OSError, ValueError, sqlite3.Error):
            self.reply(503, {"error": "Guest access temporarily unavailable"})

    def do_GET(self):
        self.reply(404, {"error": "Not found"})


def helper():
    for line in sys.stdin:
        try:
            parts = line.strip().split(" ", 1)
            username, password = (unquote(part) for part in parts)
            if username.startswith("g_"):
                ok = authenticate(username, password)
            else:
                result = subprocess.run(["/usr/lib/squid/basic_ncsa_auth", "/etc/squid/lbvpn-users"], input=line, capture_output=True, text=True, timeout=5)
                ok = result.stdout.startswith("OK")
            print("OK" if ok else "ERR", flush=True)
        except Exception:
            print("ERR", flush=True)


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else "serve"
    if command == "auth":
        helper()
    elif command == "revoke" and len(sys.argv) == 3:
        if os.geteuid() != 0:
            raise SystemExit("Run with sudo.")
        with database() as db:
            db.execute("UPDATE guests SET revoked=1 WHERE username=?", (sys.argv[2],))
        subprocess.run(["systemctl", "restart", "squid"], check=True)
        print("Guest revoked; existing proxy sessions closed.")
    elif command == "serve":
        os.umask(0o027)
        initialize()
        HTTPServer(("127.0.0.1", 9000), Handler).serve_forever()
    else:
        raise SystemExit("Usage: guest.py serve|auth|revoke USERNAME")
