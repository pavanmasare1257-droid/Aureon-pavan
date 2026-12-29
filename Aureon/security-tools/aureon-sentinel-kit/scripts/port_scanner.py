#!/usr/bin/env python3
"""Aureon Sentinel v3 - Authorized TCP connect port scanner with banner grab."""
import asyncio
import ipaddress

COMMON_PORTS = [21, 22, 23, 25, 53, 80, 110, 111, 135, 139, 143, 443, 445,
                993, 995, 1433, 1521, 2049, 3306, 3389, 5432, 5900, 6379,
                8080, 8443, 9200, 27017]

SERVICE_HINTS = {
    21: "ftp", 22: "ssh", 23: "telnet", 25: "smtp", 53: "dns", 80: "http",
    110: "pop3", 111: "rpcbind", 135: "msrpc", 139: "netbios", 143: "imap",
    443: "https", 445: "smb", 993: "imaps", 995: "pop3s", 1433: "mssql",
    1521: "oracle", 2049: "nfs", 3306: "mysql", 3389: "rdp", 5432: "postgres",
    5900: "vnc", 6379: "redis", 8080: "http-alt", 8443: "https-alt",
    9200: "elasticsearch", 27017: "mongodb"
}


def authorize():
    print("!!! SIRF AUTHORIZED TARGETS PAR HI TEST KAREIN !!!")
    ans = input("Type 'I AM AUTHORIZED' to continue: ").strip()
    if ans != "I AM AUTHORIZED":
        raise SystemExit("Authorization nahi mili. Exiting.")


def expand_targets(raw_list):
    """Accept single hosts/IPs and CIDR ranges (e.g. 192.168.1.0/28)."""
    out = []
    for t in raw_list:
        t = t.strip()
        if not t:
            continue
        try:
            net = ipaddress.ip_network(t, strict=False)
            if net.num_addresses > 256:
                raise SystemExit(f"Refusing to expand {t}: more than 256 addresses. Narrow the range.")
            out.extend(str(ip) for ip in net.hosts()) if net.num_addresses > 1 else out.append(str(net.network_address))
        except ValueError:
            out.append(t)  # hostname, not an IP/CIDR
    return out


async def _grab_banner(host, port, sem):
    async with sem:
        try:
            r, w = await asyncio.wait_for(asyncio.open_connection(host, port), timeout=1.5)
        except Exception:
            return None
        banner = None
        try:
            # Some services speak first (SSH, FTP, SMTP); don't block long on silent ones (HTTPS etc.)
            data = await asyncio.wait_for(r.read(128), timeout=0.8)
            if data:
                banner = data.decode(errors="replace").strip().split("\n")[0][:120]
        except Exception:
            pass
        w.close()
        try:
            await w.wait_closed()
        except Exception:
            pass
        return {"port": port, "service": SERVICE_HINTS.get(port, "unknown"), "banner": banner}


async def scan_host(host, ports=None):
    ports = ports or COMMON_PORTS
    sem = asyncio.Semaphore(200)
    results = await asyncio.gather(*[_grab_banner(host, p, sem) for p in ports])
    return sorted((r for r in results if r), key=lambda r: r["port"])


def main():
    authorize()
    raw = input("Targets (comma separated IPs/hostnames/CIDR): ").strip()
    targets = expand_targets([t.strip() for t in raw.split(",") if t.strip()])
    for t in targets:
        open_ports = asyncio.run(scan_host(t))
        if open_ports:
            print(f"[{t}] open ports:")
            for p in open_ports:
                extra = f" — {p['banner']}" if p["banner"] else ""
                print(f"    {p['port']}/tcp ({p['service']}){extra}")
        else:
            print(f"[{t}] open ports: none found")


if __name__ == "__main__":
    main()
