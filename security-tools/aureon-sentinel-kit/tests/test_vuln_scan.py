import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import vuln_scan


def test_server_banner_flags_old_apache():
    result = vuln_scan.check_server_banner({"Server": "Apache/2.2.15 (CentOS)"})
    assert result["findings"], "expected a finding for Apache 2.2"


def test_server_banner_clean_for_modern_server():
    result = vuln_scan.check_server_banner({"Server": "nginx/1.25.3"})
    assert result["findings"] == []


def test_debug_disclosure_detects_traceback():
    body = "Something broke\nTraceback (most recent call last):\n  File ..."
    result = vuln_scan.check_debug_disclosure(body)
    assert result["debugInfoExposed"] is True


def test_debug_disclosure_clean_body():
    result = vuln_scan.check_debug_disclosure("<html>All good</html>")
    assert result["debugInfoExposed"] is False


def test_sql_signature_matching():
    body = "Warning: mysqli_query(): something went wrong"
    hits = [name for pattern, name in vuln_scan.SQL_ERROR_SIGNATURES if pattern.search(body)]
    assert "MySQL" in hits
