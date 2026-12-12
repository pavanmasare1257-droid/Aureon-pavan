_Shared reference doc — also used by the Sentinel kit. Applies equally to CyberCore's `vulnScan.js` / `scanner.js` findings._

# Manual Verification Guide

`vuln_scan.py` / CyberCore's `vulnScan.js` only flag **indicators**. Before writing any
finding into a report, verify it manually. This keeps false positives out of your report
and avoids reporting something you haven't actually confirmed.

## Reflected-input (XSS surface) flag

The automated check only proves a marker string came back unescaped somewhere in the
response body. It does NOT prove the marker lands in a context where a browser would
execute it.

**Verify like this:**
1. Open the flagged URL in a real browser.
2. View page source (`Ctrl+U` / `Cmd+Option+U`) and search for your marker.
3. Check *where* it landed:
   - Inside `<script>...</script>` → high relevance, likely exploitable context.
   - Inside an HTML attribute without quotes, e.g. `value=MARKER>` → relevant.
   - Inside a quoted attribute, properly escaped (`&quot;`, `&lt;`) → likely NOT exploitable.
   - Inside a plain text node, HTML-escaped (`&lt;script&gt;`) → NOT exploitable, false positive.
4. If it looks like a real context, confirm using your browser's own dev tools only — type a
   harmless string like `test123` into the same field and watch where it renders. Do not type
   `<script>` payloads into a production system outside an authorized test window.
5. For a real test, use Burp Suite's / OWASP ZAP's built-in passive+active scanners (see the
   tool-usage guide) which are designed and maintained specifically for this and include
   proper safety rails (scope control, request throttling, context analysis).

## SQL error-signature flag

The automated check only proves a single quote produced a recognizable DB error string.
It does NOT prove the parameter is actually exploitable for extracting data.

**Verify like this:**
1. Re-request the same URL without the single quote — confirm the error disappears.
2. Try a harmless variation, e.g. two single quotes (`''`) — if the error also disappears,
   that's consistent with unsanitized input reaching a query (stronger signal).
3. Stop there for a manual check. Do not attempt to actually extract data, enumerate tables,
   or chain the finding into a working exploit — that step needs a dedicated, properly
   authorized testing tool (sqlmap) run under the engagement's actual rules of engagement,
   not ad-hoc scripting.
4. Document what you observed (the error string, the exact request) in the report and mark
   it for a qualified tester / sqlmap run under the signed scope.

## Outdated server-banner flag

1. Note the exact version string reported (e.g. `Apache/2.2.15`).
2. Check it against the vendor's own changelog/EOL page and the CVE database
   (https://nvd.nist.gov/vuln/search) for that exact version.
3. A banner can also be spoofed/misconfigured — don't assume the reported version is accurate
   without a secondary confirmation (e.g. a version-specific behavior check) if it matters for
   the report.

## Debug/stack-trace disclosure flag

1. Manually re-request the flagged URL and read the actual error text.
2. Confirm it's really leaking internal detail (file paths, stack frames, library versions)
   and not just an expected, generic error page that happens to contain one of the matched
   phrases (the check uses simple substring matching, so false positives are possible here).

## General rule
If a finding needs more than reading a response to confirm, it needs a **dedicated,
maintained security tool** run inside the engagement's actual authorized scope — not a
custom script. See `tool-usage-guide.md` for which tool fits which finding.
