#!/usr/bin/env python3
"""Aureon Sentinel v4 - Safe PASSIVE vulnerability surface checks.

Everything here sends at most one or two harmless, non-destructive GET
requests and only *observes* the response. It never attempts to actually
exploit a finding (no data extraction, no auth bypass, no payload chains).
Use only on scope-guarded, authorized targets.
"""
import re
import urllib.request
import urllib.parse
import ssl

XSS_MARKER = "AureonXSSCheck_7f3a"
SQL_ERROR_SIGNATURES = [
    (re.compile(r"you have an error in your sql syntax", re.I), "MySQL"),
    (re.compile(r"warning: mysqli?_", re.I), "MySQL"),
    (re.compile(r"unterminated quoted string", re.I), "SQLite/Generic"),
    (re.compile(r"pg_query\(\)|postgresql.*error", re.I), "PostgreSQL"),
    (re.compile(r"ora-\d{5}", re.I), "Oracle"),
    (re.compile(r"microsoft ole db provider for odbc drivers", re.I), "MSSQL/ODBC"),
    (re.compile(r"sqlstate\[", re.I), "Generic SQL (PDO)")
]

OUTDATED_SERVER_PATTERNS = [
    (re.compile(r"Apache/2\.2(\.|$)"), "Apache 2.2 is end-of-life — check for newer version + known CVEs."),
    (re.compile(r"Apache/1\."), "Apache 1.x is extremely outdated."),
    (re.compile(r"nginx/0\.|nginx/1\.[0-9]\."), "Old nginx release — verify against current CVE list."),
    (re.compile(r"PHP/5\."), "PHP 5.x reached end-of-life — check for newer version."),
    (re.compile(r"PHP/7\.[0-3]\b"), "PHP 7.0-7.3 reached end-of-life."),
    (re.compile(r"OpenSSL/0\.9|OpenSSL/1\.0\.0"), "Very old OpenSSL — likely has multiple known CVEs."),
]

STACK_TRACE_SIGNS = [
    "Traceback (most recent call last)", "at Object.<anonymous>", "Whitelabel Error Page",
    "Fatal error:", "Warning: include(", "System.Exception", "NullPointerException"
]


def _get(url, timeout=8):
    ctx = ssl.create_default_context()
    req = urllib.request.Request(url, headers={"User-Agent": "AureonSentinel/4.0 (authorized passive check)"})
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as r:
        body = r.read(200_000).decode(errors="replace")
        return r.status, dict(r.headers), body


def check_reflected_xss(url, param="q"):
    """Passive check: does an unescaped marker come back verbatim in the HTML body?
    This only PROVES reflection, not exploitability — a WAF/encoding could still block real XSS.
    """
    sep = "&" if "?" in url else "?"
    test_url = f"{url}{sep}{param}={urllib.parse.quote(XSS_MARKER)}"
    try:
        status, _, body = _get(test_url)
        reflected_raw = XSS_MARKER in body
        return {
            "url": test_url, "status": status, "reflected": reflected_raw,
            "note": "Reflected raw in response body — verify manually whether it lands in an executable HTML context."
            if reflected_raw else "Marker not reflected unescaped on this parameter/path."
        }
    except Exception as e:
        return {"url": test_url, "error": str(e)}


def check_sql_error_signatures(url, param="id"):
    """Passive check: append a single quote and look for a DB error message.
    This is an ERROR-BASED DETECTION ONLY — no data is extracted, no boolean/time-based
    injection chain is run, and nothing beyond a single character is sent.
    """
    sep = "&" if "?" in url else "?"
    test_url = f"{url}{sep}{param}='"
    try:
        status, _, body = _get(test_url)
        hits = [(name) for pattern, name in SQL_ERROR_SIGNATURES if pattern.search(body)]
        return {
            "url": test_url, "status": status,
            "possibleInjectionPoint": bool(hits),
            "matchedDbSignatures": hits,
            "note": "A DB error signature appearing here suggests unsanitized input reaching a query. "
                    "This does NOT confirm exploitability — validate manually and responsibly."
        }
    except Exception as e:
        return {"url": test_url, "error": str(e)}


def check_server_banner(headers):
    server = headers.get("Server", "")
    powered = headers.get("X-Powered-By", "")
    findings = []
    for pattern, note in OUTDATED_SERVER_PATTERNS:
        if pattern.search(server) or pattern.search(powered):
            findings.append(note)
    return {"server": server or None, "poweredBy": powered or None, "findings": findings}


def check_debug_disclosure(body):
    hits = [s for s in STACK_TRACE_SIGNS if s in body]
    return {"debugInfoExposed": bool(hits), "matched": hits}


def run_passive_scan(url, xss_param="q", sqli_param="id"):
    """Run all passive checks against one URL. Authorized/scope-guarded targets only."""
    if not url.startswith(("http://", "https://")):
        url = "https://" + url
    try:
        _, headers, body = _get(url)
    except Exception as e:
        return {"url": url, "error": str(e)}
    return {
        "url": url,
        "serverBanner": check_server_banner(headers),
        "debugDisclosure": check_debug_disclosure(body),
        "reflectedXss": check_reflected_xss(url, xss_param),
        "sqlErrorSignature": check_sql_error_signatures(url, sqli_param),
        "note": "All checks above are passive/non-destructive and are indicators, not confirmed vulnerabilities."
    }


if __name__ == "__main__":
    import sys
    import json
    if len(sys.argv) < 2:
        print("Usage: python3 vuln_scan.py <authorized-url>")
        sys.exit(1)
    print(json.dumps(run_passive_scan(sys.argv[1]), indent=2))
