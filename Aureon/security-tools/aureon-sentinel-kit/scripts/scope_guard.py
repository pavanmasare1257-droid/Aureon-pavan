#!/usr/bin/env python3
"""Aureon Sentinel v3 - Scope guard: sirf scope.txt ke targets allowed (CIDR-aware)."""
import os
import ipaddress
import socket

_CACHE = None


def _allowed():
    global _CACHE
    if _CACHE is not None:
        return _CACHE
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scope.txt")
    allowed = set()
    if os.path.exists(path):
        for line in open(path):
            line = line.strip()
            if line and not line.startswith("#"):
                allowed.add(line.lower().replace("web:", "").strip())
    _CACHE = allowed
    return allowed


def _norm(t):
    return (t.lower().replace("https://", "").replace("http://", "")
            .strip().strip("/").split("/")[0])


def _ip_in_any_cidr(ip_str, allowed):
    try:
        ip = ipaddress.ip_address(ip_str)
    except ValueError:
        return False
    for a in allowed:
        try:
            net = ipaddress.ip_network(a, strict=False)
            if ip in net:
                return True
        except ValueError:
            continue
    return False


def guard(target):
    """Agar target scope mein nahi hai -> SystemExit (test abort). CIDR ranges in scope.txt supported."""
    t = _norm(target)
    allowed = _allowed()
    if any(t == a or t.endswith("." + a) for a in allowed):
        return target
    # direct IP match against any CIDR range in scope.txt
    if _ip_in_any_cidr(t, allowed):
        return target
    # hostname resolves into an allowed CIDR range
    try:
        resolved = socket.gethostbyname(t)
        if _ip_in_any_cidr(resolved, allowed):
            return target
    except socket.error:
        pass
    raise SystemExit(f"SCOPE VIOLATION: '{target}' scope.txt mein nahi hai. Abort.")


def in_scope(target):
    try:
        guard(target)
        return True
    except SystemExit:
        return False
