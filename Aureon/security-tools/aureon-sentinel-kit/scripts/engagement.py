#!/usr/bin/env python3
"""Aureon Sentinel v4 - Multi-phase authorized engagement runner.

Phases: RECON -> SCAN -> ANALYZE -> VALIDATE -> REPORT
Har target scope_guard se guzarta hai (CIDR-aware); har step engagement.log mein.
Output: engagement_report.json (machine-readable) + engagement_report.md (human-readable)
+ a timestamped copy under history/ for scan-history tracking.

ANALYZE phase runs the passive vuln_scan checks + ai_analysis (local heuristics
by default — wire call_llm to your Aureon backend's own AI function for richer output).
"""
import json
import asyncio
import datetime
import os
import socket
import sys
import shutil

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import port_scanner
import http_check
import ssl_check
import scope_guard
import vuln_scan
import ai_analysis

HERE = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(HERE, "..", "engagement.log")
HISTORY_DIR = os.path.join(HERE, "..", "history")


def log(msg):
    line = f"[{datetime.datetime.now().isoformat(timespec='seconds')}] {msg}"
    print(line)
    with open(LOG, "a") as f:
        f.write(line + "\n")


def load_scope(path):
    targets, web = [], []
    for line in open(path):
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.lower().startswith("web:"):
            web.append(scope_guard.guard(line[4:].strip()))
        else:
            targets.append(scope_guard.guard(line))
    return targets, web


def phase_recon(targets):
    log("PHASE 1/5 RECON start")
    info = {}
    for t in targets:
        try:
            ip = socket.gethostbyname(t)
            info[t] = {"ip": ip}
            log(f"  recon {t} -> {ip}")
        except Exception as e:
            info[t] = {"ip": None, "error": str(e)}
            log(f"  recon {t} FAILED: {e}")
    return info


def phase_scan(targets):
    log("PHASE 2/5 SCAN start")
    out = {}
    for t in targets:
        ports = asyncio.run(port_scanner.scan_host(t))
        out[t] = ports
        log(f"  scan {t}: {len(ports)} open port(s)" if ports else f"  scan {t}: no open ports")
    return out


def phase_analyze(web):
    """Passive vulnerability-surface checks, non-destructive, authorized targets only."""
    log("PHASE 3/5 ANALYZE start")
    out = {}
    for w in web:
        try:
            result = vuln_scan.run_passive_scan(w)
            out[w] = result
            flags = []
            if result.get("reflectedXss", {}).get("reflected"):
                flags.append("reflected-input")
            if result.get("sqlErrorSignature", {}).get("possibleInjectionPoint"):
                flags.append("sql-error-signature")
            log(f"  analyze {w}: {', '.join(flags) if flags else 'no passive flags'}")
        except Exception as e:
            out[w] = {"error": str(e)}
            log(f"  analyze {w} FAILED: {e}")
    return out


def phase_validate(web):
    log("PHASE 4/5 VALIDATE start")
    out = {}
    for w in web:
        entry = {"headers": http_check.check(w)}
        host = w.replace("https://", "").replace("http://", "").split("/")[0]
        entry["tls"] = ssl_check.check(host)
        out[w] = entry
    return out


def _risk_summary(scan, webres, analysis):
    reasons = []
    total_open = sum(len(v) for v in scan.values())
    if total_open:
        reasons.append(f"{total_open} open port(s) across {len(scan)} target(s)")
    for w, entry in webres.items():
        missing = entry.get("headers", {}).get("missing") or []
        if missing:
            reasons.append(f"{w}: {len(missing)} missing security header(s)")
        tls = entry.get("tls", {})
        if tls.get("weakProtocol"):
            reasons.append(f"{w}: weak TLS protocol ({tls.get('protocol')})")
        if isinstance(tls.get("days_left"), int) and tls["days_left"] < 14:
            reasons.append(f"{w}: TLS cert expiring in {tls['days_left']} day(s)")
    for w, result in analysis.items():
        if result.get("reflectedXss", {}).get("reflected"):
            reasons.append(f"{w}: possible reflected-input (XSS surface) — verify manually")
        if result.get("sqlErrorSignature", {}).get("possibleInjectionPoint"):
            reasons.append(f"{w}: SQL error signature returned — verify manually")
        if result.get("serverBanner", {}).get("findings"):
            reasons.append(f"{w}: {result['serverBanner']['findings'][0]}")
    return reasons


def phase_report(recon, scan, webres, analysis, call_llm=None):
    log("PHASE 5/5 REPORT start")
    reasons = _risk_summary(scan, webres, analysis)
    combined_findings = {"recon": recon, "open_ports": scan, "web": webres, "vuln_scan": analysis}
    ai = ai_analysis.analyze_with_ai(combined_findings, call_llm=call_llm)

    report = {
        "engagement": str(datetime.datetime.now()),
        "recon": recon, "open_ports": scan, "web": webres, "analysis": analysis,
        "risk_notes": reasons, "ai_analysis": ai
    }
    json_path = os.path.join(HERE, "..", "engagement_report.json")
    with open(json_path, "w") as f:
        json.dump(report, f, indent=2)

    md_path = os.path.join(HERE, "..", "engagement_report.md")
    lines = [f"# Engagement Report — {report['engagement']}", ""]
    lines.append(f"## AI Summary ({ai.get('riskLevel', 'unknown').upper()}, score {ai.get('riskScore')})")
    lines.append(ai.get("summary", ""))
    for item in ai.get("findings", []):
        fp = " (possible false positive)" if item.get("likelyFalsePositive") else ""
        lines.append(f"\n### {item.get('title')}{fp}")
        lines.append(item.get("explanation", ""))
        lines.append(f"**Remediation:** {item.get('remediation', '')}")
    lines.append("\n## Raw risk notes")
    lines += [f"- {r}" for r in reasons] if reasons else ["- No notable findings from automated checks."]
    lines.append("\n## Recon")
    for t, info in recon.items():
        lines.append(f"- {t} -> {info.get('ip') or info.get('error')}")
    lines.append("\n## Open ports")
    for t, ports in scan.items():
        if ports:
            lines.append(f"- {t}:")
            for p in ports:
                extra = f" — {p['banner']}" if p.get("banner") else ""
                lines.append(f"    - {p['port']}/tcp ({p['service']}){extra}")
        else:
            lines.append(f"- {t}: none found")
    lines.append("\n## Web checks")
    for w, entry in webres.items():
        lines.append(f"- {w}: missing headers = {entry.get('headers', {}).get('missing')}")
    with open(md_path, "w") as f:
        f.write("\n".join(lines))

    # scan history: keep a timestamped copy alongside the live report
    os.makedirs(HISTORY_DIR, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M%S")
    shutil.copy(json_path, os.path.join(HISTORY_DIR, f"engagement_{stamp}.json"))

    log(f"  report -> {json_path}")
    log(f"  report -> {md_path}")
    log(f"  history -> history/engagement_{stamp}.json")
    return json_path, md_path


def main(call_llm=None):
    """call_llm: optional callable(prompt)->str wired to your Aureon AI backend for richer
    AI analysis in the REPORT phase. Omit it to use local heuristic scoring instead."""
    scope_path = os.path.join(HERE, "..", "scope.txt")
    targets, web = load_scope(scope_path)
    if not targets and not web:
        log("scope.txt khali hai — pehle authorized targets add karo.")
        return
    log("=" * 50)
    log("ENGAGEMENT START (authorized scope only)")
    recon = phase_recon(targets)
    scan = phase_scan(targets)
    analysis = phase_analyze(web)
    webres = phase_validate(web)
    phase_report(recon, scan, webres, analysis, call_llm=call_llm)
    log("ENGAGEMENT COMPLETE")


if __name__ == "__main__":
    main()
