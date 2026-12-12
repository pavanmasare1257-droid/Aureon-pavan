_Shared reference doc — also used by the Sentinel kit. Applies equally to CyberCore's `vulnScan.js` / `scanner.js` findings._

# Using Industry-Standard Tools on Authorized Scope

This kit's own scripts are intentionally limited to passive, non-destructive checks. For
anything beyond that — confirming exploitability, going deeper on a finding — use the
established, actively-maintained tools built for that purpose. They already have proper
safety rails (scope control, throttling, context-aware payload handling) that a quick
custom script won't.

**Every tool below must be pointed only at targets in your signed `scope.txt` / Rules of
Engagement, during the agreed testing window.**

## sqlmap — confirming / assessing SQL injection
Use after `vuln_scan.py` flags a possible SQL error-signature and you've manually confirmed
the error pattern (see `manual-verification-guide.md`).
```bash
# install: pip install sqlmap  (or clone github.com/sqlmapproject/sqlmap)
sqlmap -u "https://authorized-target.example/page?id=1" \
  --batch --level=1 --risk=1 \
  --technique=B
```
- Start at `--level=1 --risk=1` (lowest intrusiveness) and only increase within your
  authorized scope and testing window.
- `--risk=3` can include payloads that modify data — never use that without explicit
  written sign-off for that level of testing.
- Always pass `--batch` only once you understand what it will do automatically; for a first
  run, omit it and answer prompts manually so you see exactly what sqlmap is trying.

## Burp Suite — XSS, auth, business-logic issues
Use its Proxy to capture authorized traffic, Repeater to manually replay/modify requests
(this is the right place to actually test an XSS payload safely, one request at a time,
against your own authorized target), and its Scanner (Pro) for automated active checks
scoped to your target.
- Set the Target → Scope to your authorized hosts only before running any active scan.
- Community Edition covers Proxy/Repeater/Intruder (rate-limited); Scanner is Pro-only.

## OWASP ZAP — free alternative to Burp for automated scanning
```bash
# Baseline (passive only, safe default):
docker run -t owasp/zap2docker-stable zap-baseline.py -t https://authorized-target.example

# Full active scan (more intrusive — authorized scope + testing window only):
docker run -t owasp/zap2docker-stable zap-full-scan.py -t https://authorized-target.example
```

## Nikto — quick web-server misconfiguration sweep
```bash
nikto -h https://authorized-target.example
```
Good complement to `http_check.py`/`ssl_check.py` for a broader misconfiguration sweep.

## Nmap NSE scripts — deeper service enumeration
CyberCore/`port_scanner.py` only do a basic TCP connect scan. For deeper, authorized service
enumeration:
```bash
nmap -sV --script=vuln -p <ports> authorized-target.example
```
`--script=vuln` runs Nmap's vulnerability-detection scripts — still non-exploiting by design,
but more thorough than this kit's own banner-only checks.

## How this fits the kit's workflow
1. `engagement.py` (RECON→SCAN→ANALYZE→VALIDATE→REPORT) gives you the first pass and flags
   candidates.
2. `manual-verification-guide.md` tells you how to manually confirm each flag type.
3. For anything that needs deeper confirmation, hand it to the matching tool above, still
   inside the same signed scope.
4. Bring the combined results back into `report_template.md` for the final write-up.
