#!/usr/bin/env python3
"""Aureon Sentinel v3 - HTTP security headers, cookies, CORS check (authorized targets only)."""
import urllib.request
import ssl

SEC_HEADERS = ["Strict-Transport-Security", "Content-Security-Policy",
               "X-Frame-Options", "X-Content-Type-Options",
               "Referrer-Policy", "Permissions-Policy"]

PROBE_ORIGIN = "https://aureon-sentinel-probe.invalid"


def _check_cookies(headers):
    cookies = headers.get_all("Set-Cookie") or []
    issues = []
    for c in cookies:
        lower = c.lower()
        name = c.split("=")[0].strip()
        missing = []
        if "secure" not in lower:
            missing.append("Secure")
        if "httponly" not in lower:
            missing.append("HttpOnly")
        if "samesite" not in lower:
            missing.append("SameSite")
        if missing:
            issues.append({"cookie": name, "missing": missing})
    return issues


def _check_cors(url):
    req = urllib.request.Request(url, headers={
        "User-Agent": "AureonSentinel/3.0", "Origin": PROBE_ORIGIN
    })
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=8, context=ctx) as r:
            allow_origin = r.headers.get("Access-Control-Allow-Origin")
            allow_creds = r.headers.get("Access-Control-Allow-Credentials")
            findings = []
            if allow_origin == "*" and allow_creds == "true":
                findings.append("Wildcard ACAO with allow-credentials: true (verify — usually invalid per spec).")
            if allow_origin == PROBE_ORIGIN:
                findings.append("Server reflects arbitrary Origin header back in ACAO.")
            return {"allowOrigin": allow_origin, "findings": findings}
    except Exception as e:
        return {"error": str(e)}


def check(url):
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": "AureonSentinel/3.0"})
    try:
        with urllib.request.urlopen(req, timeout=8, context=ctx) as r:
            headers = r.headers
            missing = [h for h in SEC_HEADERS if h not in headers]
            cookie_issues = _check_cookies(headers)
            cors = _check_cors(url)
            print(f"[{url}] status={r.status}")
            print("  missing security headers:", missing if missing else "none - good")
            if cookie_issues:
                print("  cookie issues:", cookie_issues)
            if cors.get("findings"):
                print("  CORS findings:", cors["findings"])
            return {
                "url": url, "status": r.status, "missing": missing,
                "cookieIssues": cookie_issues, "cors": cors
            }
    except Exception as e:
        print(f"[{url}] ERROR: {e}")
        return {"url": url, "error": str(e)}


if __name__ == "__main__":
    import sys
    for u in sys.argv[1:]:
        check(u)
