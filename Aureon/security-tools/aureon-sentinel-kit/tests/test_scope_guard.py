"""Smoke tests for scope_guard. Run: pytest tests/ -v
No network calls — pure logic tests against a temp scope.txt.
"""
import os
import sys
import importlib

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))


def _reload_with_scope(tmp_path, lines):
    scope_file = tmp_path / "scope.txt"
    scope_file.write_text("\n".join(lines))
    import scope_guard
    importlib.reload(scope_guard)
    scope_guard._CACHE = None
    # monkeypatch the path it reads from
    orig = scope_guard._allowed
    def _allowed_patched():
        allowed = set()
        for line in open(scope_file):
            line = line.strip()
            if line and not line.startswith("#"):
                allowed.add(line.lower().replace("web:", "").strip())
        return allowed
    scope_guard._allowed = _allowed_patched
    return scope_guard


def test_exact_hostname_in_scope(tmp_path):
    sg = _reload_with_scope(tmp_path, ["example.com"])
    assert sg.in_scope("example.com") is True


def test_subdomain_in_scope(tmp_path):
    sg = _reload_with_scope(tmp_path, ["example.com"])
    assert sg.in_scope("api.example.com") is True


def test_out_of_scope_rejected(tmp_path):
    sg = _reload_with_scope(tmp_path, ["example.com"])
    assert sg.in_scope("not-example.com") is False


def test_ip_in_cidr_range(tmp_path):
    sg = _reload_with_scope(tmp_path, ["192.168.1.0/28"])
    assert sg.in_scope("192.168.1.5") is True
    assert sg.in_scope("192.168.1.200") is False


def test_web_prefix_stripped(tmp_path):
    sg = _reload_with_scope(tmp_path, ["web: example.com"])
    assert sg.in_scope("example.com") is True
