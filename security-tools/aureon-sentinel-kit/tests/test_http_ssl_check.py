import os
import sys
from email.message import Message

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import http_check


def _headers_from(pairs):
    m = Message()
    for k, v in pairs:
        m[k] = v
    return m


def test_check_cookies_flags_missing_attrs():
    headers = _headers_from([("Set-Cookie", "sessionid=abc123; Path=/")])
    issues = http_check._check_cookies(headers)
    assert len(issues) == 1
    assert issues[0]["cookie"] == "sessionid"
    assert "Secure" in issues[0]["missing"]
    assert "HttpOnly" in issues[0]["missing"]


def test_check_cookies_passes_when_flags_present():
    headers = _headers_from([("Set-Cookie", "sessionid=abc123; Secure; HttpOnly; SameSite=Strict")])
    issues = http_check._check_cookies(headers)
    assert issues == []


def test_check_cookies_no_cookies():
    headers = _headers_from([])
    assert http_check._check_cookies(headers) == []
