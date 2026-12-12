#!/usr/bin/env python3
"""Aureon Sentinel v3 - TLS certificate, protocol and cipher check."""
import ssl
import socket
import datetime

WEAK_PROTOCOLS = {"SSLv2", "SSLv3", "TLSv1", "TLSv1.1"}


def check(host, port=443):
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, port), timeout=6) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as s:
                cert = s.getpeercert()
                cipher_name, protocol, _ = s.cipher()
        exp = datetime.datetime.strptime(cert["notAfter"], "%b %d %H:%M:%S %Y %Z")
        days = (exp - datetime.datetime.utcnow()).days
        weak = protocol in WEAK_PROTOCOLS
        print(f"[{host}:{port}] TLS ok, protocol={protocol}{' (WEAK)' if weak else ''}, "
              f"cipher={cipher_name}, expires {exp.date()} ({days} days left)")
        return {
            "host": host, "protocol": protocol, "weakProtocol": weak,
            "cipher": cipher_name, "expires": str(exp.date()), "days_left": days
        }
    except Exception as e:
        print(f"[{host}:{port}] ERROR: {e}")
        return {"host": host, "error": str(e)}


if __name__ == "__main__":
    import sys
    check(sys.argv[1] if len(sys.argv) > 1 else "localhost")
