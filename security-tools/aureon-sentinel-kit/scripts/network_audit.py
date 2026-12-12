#!/usr/bin/env python3
"""Aureon Sentinel v3 - Automated audit runner (authorized scope only, scope-guarded).

scope.txt format:
    192.168.1.1          -> port scan
    192.168.1.0/28       -> port scan (CIDR range, max 256 addresses)
    web: example.com     -> HTTP headers + TLS check
Lines starting with # are ignored.
"""
import json
import asyncio
import datetime
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import port_scanner
import http_check
import ssl_check
import scope_guard

HERE = os.path.dirname(os.path.abspath(__file__))


def load_scope(path):
    targets, web = [], []
    with open(path) as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if line.lower().startswith("web:"):
                web.append(scope_guard.guard(line[4:].strip()))
            else:
                targets.append(scope_guard.guard(line))
    return targets, web


def main():
    scope_path = os.path.join(HERE, "..", "scope.txt")
    targets, web = load_scope(scope_path)
    if not targets and not web:
        print("scope.txt khali hai — pehle apne authorized targets add karein.")
        return
    results = {"date": str(datetime.datetime.now()), "scope_file": scope_path, "targets": {}, "web": {}}
    for t in targets:
        ports = asyncio.run(port_scanner.scan_host(t))
        results["targets"][t] = {"open_ports": ports}
        print(f"[scan] {t}: {len(ports)} open port(s)" if ports else f"[scan] {t}: no open ports found")
    for w in web:
        entry = {"headers": http_check.check(w)}
        host = w.replace("https://", "").replace("http://", "").split("/")[0]
        entry["tls"] = ssl_check.check(host)
        results["web"][w] = entry
    out = os.path.join(HERE, "..", "report.json")
    with open(out, "w") as f:
        json.dump(results, f, indent=2)
    print("Report saved:", out)


if __name__ == "__main__":
    main()
