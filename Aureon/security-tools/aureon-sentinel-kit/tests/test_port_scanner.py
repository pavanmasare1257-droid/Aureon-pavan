import os
import sys
import asyncio

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "scripts"))
import port_scanner


def test_expand_targets_cidr():
    out = port_scanner.expand_targets(["192.168.1.0/30"])
    assert out == ["192.168.1.1", "192.168.1.2"]


def test_expand_targets_single_ip():
    out = port_scanner.expand_targets(["10.0.0.5"])
    assert out == ["10.0.0.5"]


def test_expand_targets_hostname_passthrough():
    out = port_scanner.expand_targets(["example.com"])
    assert out == ["example.com"]


def test_expand_targets_refuses_huge_range():
    try:
        port_scanner.expand_targets(["10.0.0.0/16"])
        assert False, "should have raised SystemExit for >256 addresses"
    except SystemExit:
        pass


def test_scan_host_closed_port_returns_empty():
    # 127.0.0.1 on an almost-certainly-closed high port -> no open ports
    result = asyncio.run(port_scanner.scan_host("127.0.0.1", ports=[65000]))
    assert result == []
