# Aureon Sentinel — Security Testing Kit v4.0

**Sirf authorized testing ke liye** — apne systems, lab VMs, ya written permission.

## What's new in v4
- **Bug fixes**: confirmed no import errors / no engagement.py syntax errors (root cause of earlier
  confusion was hyphenated filenames — `port-scanner.py` etc. can't be `import`ed in Python; v3 already
  renamed them to `port_scanner.py` style and v4 keeps that).
- **tests/**: pytest-style test suite (13 tests) covering scope_guard (CIDR + hostname matching),
  port_scanner (CIDR expansion, closed-port handling), http_check (cookie-flag parsing), and
  vuln_scan (signature matching) — all mock-based, no live network needed. Run with:
  ```bash
  pip install pytest
  pytest tests/ -v
  ```
- **scripts/vuln_scan.py** — safe, PASSIVE vulnerability-surface checks:
  - Reflected-input (XSS surface) check: sends one harmless marker, checks if it comes back unescaped.
  - SQL error-signature check: appends a single quote, looks for a DB error message (error-based
    detection only — no data extraction, no injection chain).
  - Outdated server/software banner check against a small known-old-version list.
  - Debug/stack-trace disclosure check.
  - **Nothing here exploits anything** — every check is a single non-destructive GET request.
- **scripts/ai_analysis.py** — AI-assisted explanation of findings: summary, risk score, per-finding
  false-positive flag + remediation suggestion. Provider-agnostic: pass it a `call_llm(prompt)->str`
  function wired to your Aureon backend's existing Gemini/Groq call (see `server.js`). Works offline
  too, with a local heuristic fallback if you don't wire an LLM.
- **scripts/engagement.py** — now 5 phases: **RECON → SCAN → ANALYZE → VALIDATE → REPORT**. ANALYZE
  runs the passive vuln_scan checks; REPORT now includes the AI analysis section in both the JSON and
  the Markdown report.
- **Scan history**: every engagement run also saves a timestamped copy under `history/`.
  `scripts/history.py` lists/reads past runs.
- **scripts/scheduler_example.py** — minimal stdlib loop for periodic runs in a long-lived session;
  README also documents the crontab approach for real unattended scheduling.

## Feature map

| Feature | v4 mein kya hai |
|---|---|
| Automated Network Recon | `engagement.py` → `phase_recon()` |
| TCP Port Scanning | `scripts/port_scanner.py` (banner grab + CIDR) |
| HTTP Security Audit | `scripts/http_check.py` (headers + cookies + CORS) |
| SSL/TLS Analysis | `scripts/ssl_check.py` (expiry + weak protocol/cipher) |
| Scope Guard | `scripts/scope_guard.py` (CIDR-aware) |
| Advanced Vulnerability Scanner (passive) | `scripts/vuln_scan.py` |
| AI Security Intelligence | `scripts/ai_analysis.py` |
| Multi-Phase Engagement (RECON→SCAN→ANALYZE→VALIDATE→REPORT) | `scripts/engagement.py` |
| Engagement Logging | `engagement.log` |
| Scan history | `history/` + `scripts/history.py` |
| Scheduled assessments | `scripts/scheduler_example.py` + crontab example above |
| Automated Security Audit (JSON report) | `scripts/network_audit.py` |
| Exploit Development Lab | `lab/` (toy binary, VM-only) |
| Rules of Engagement | `docs/rules-of-engagement.md` |
| OWASP Vulnerability Checklist | `checklists/web-vuln-checklist.md` |
| Professional Pentest Reporting | `docs/report_template.md` |
| Manual finding verification (how to confirm a flag without building exploit tooling) | `docs/manual-verification-guide.md` |
| Using sqlmap/Burp/ZAP/Nikto on authorized scope | `docs/tool-usage-guide.md` |
| Concrete fix steps per finding type | `docs/remediation-guide.md` |

## Quick start
```bash
pip install pytest          # optional, for running tests/
pytest tests/ -v             # run the test suite

# scope.txt mein authorized targets daalo (single IP/host, CIDR, ya web: hostname)
python3 scripts/engagement.py
cat engagement_report.md     # includes AI summary + remediation suggestions
python3 scripts/history.py   # list past runs
```

## Wiring real AI analysis (optional)
By default `ai_analysis.py` uses local heuristics (no API key needed). To get real AI-written
explanations, pass it a function wired to your existing Aureon backend's AI call, e.g.:
```python
import ai_analysis
def call_llm(prompt):
    # reuse whatever Aureon's server.js already uses (Gemini/Groq) — call its HTTP API here
    # and return the raw text response.
    ...
result = ai_analysis.analyze_with_ai(findings, call_llm=call_llm)
```

## Important — read this
- Still a standalone **Python CLI toolkit** — not merged into Aureon's Node backend. Run it yourself
  against scope-guarded, authorized targets, from your terminal/Codespace.
- `vuln_scan.py` checks are intentionally **passive and non-destructive**. They flag *indicators*
  (reflection, error signatures, old banners) — none of them confirm or exploit a vulnerability.
  Always verify manually and responsibly before reporting a finding as real.
- `scope.txt` is a **self-declared** list — it is not proof of authorization. Keep your actual written
  permission (email, signed scope, bug-bounty rules) on file per `docs/LEGAL-AND-SCOPE.md`.
- Real-world exploit chains, credential attacks, and attacks on third-party/production systems without
  written authorization are out of scope for this kit, however it's configured.
