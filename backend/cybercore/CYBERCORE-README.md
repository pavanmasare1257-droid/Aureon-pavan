# AUREON CYBERCORE v3 — Defensive Security Module

A standalone, drop-in Node.js/Express module for **authorized defensive security assessments**.
Mount it into your existing Aureon backend; it doesn't touch the rest of your app.

## What's new in v3
- **Passive vulnerability scanner** (`vulnScan.js`): reflected-input (XSS surface) check, SQL
  error-signature check, outdated server-banner check, debug/stack-trace disclosure check. Every
  check is a single harmless GET request — no exploitation, no data extraction.
- **API surface check** (`/api-scan`): verbose-error disclosure + rate-limit-header presence.
- **AI-assisted analysis** (`aiAnalysis.js` / `/ai-analyze`): summary, risk score, per-finding
  false-positive flag + remediation. Provider-agnostic — wire `setAICallback()` to Aureon's existing
  Gemini/Groq call; falls back to local heuristic scoring if you don't.
- **Scan history** (`history.js`): file-based store (swap for Firestore in production), `/history`
  and `/history/diff` endpoints to see what changed between the last two scans of a target.
- `routes.js` now exports `{ router, setAICallback }` instead of a bare router — update your mount
  code (see Install section below).

## What was in v2
- Cookie flag check (Secure / HttpOnly / SameSite)
- CORS misconfiguration check (wildcard + credentials, origin reflection)
- HTTP methods check (flags TRACE/PUT/DELETE/CONNECT if advertised)
- TLS weak-protocol + cipher detection, not just expiry
- Numeric risk score + level (low/medium/high) computed from all checks
- Markdown report export (`/assessment/report`) — downloadable from the dashboard
- Built-in per-IP rate limiting (20 req/min by default, in-memory)

## Included
- HTTP security-header review
- TLS certificate, protocol and cipher check
- DNS lookup (A/AAAA/MX/NS/TXT, basic SPF detection)
- Cookie flag review
- CORS misconfiguration check
- HTTP methods check
- Optional Nmap TCP connect scan (fixed, non-scripted arguments)
- Risk score + Markdown report
- Dashboard UI

## Not included
- Exploit execution, credential attacks, stealth, persistence, destructive testing.
- This is a starter module, not a replacement for a professional penetration test.
- Only assess systems you own or have explicit written permission to test.

## Requirements
- Node.js 18+
- Express 4 or 5 in your existing backend
- Optional: Nmap installed on the backend host for port scanning

## Install in an existing Aureon backend
1. Copy the `cybercore/` directory into your backend project.
2. Install dependencies if needed:
   ```bash
   npm install express
   ```
3. In your backend entry file (e.g. `server.js`):
   ```js
   const { router: cyberCoreRouter, setAICallback } = require("./cybercore/routes");

   // Optional: reuse Aureon's existing Gemini/Groq call for real AI analysis.
   // setAICallback(async (prompt) => {
   //   const result = await callGeminiWithModel(prompt); // whatever Aureon already exports
   //   return result.text;
   // });

   app.use("/api/cybercore", require("./middleware/requireAuth"), cyberCoreRouter);
   ```
   Adjust the auth middleware path to your actual project — **do not** expose this
   router publicly without authentication.
4. Open `cybercore/dashboard.html` locally, or serve it from an authenticated static route.
5. If deployed on Render, redeploy the Render service after copying files in.

## API
All POST requests require:
```json
{ "target": "https://example.com", "authorized": true }
```
`authorized: true` is an acknowledgement, not proof of permission. Your backend must
enforce real authentication and access policy on top of this.

- `POST /api/cybercore/headers`
- `POST /api/cybercore/tls`
- `POST /api/cybercore/dns`
- `POST /api/cybercore/cookies`
- `POST /api/cybercore/cors`
- `POST /api/cybercore/methods`
- `POST /api/cybercore/nmap` (requires Nmap; host/IP only)
- `POST /api/cybercore/assessment` (all checks, JSON)
- `POST /api/cybercore/assessment/report` (all checks, Markdown file download)
- `POST /api/cybercore/vuln-scan` (passive XSS/SQLi-signature/banner checks)
- `POST /api/cybercore/api-scan` (verbose-error + rate-limit-header check)
- `POST /api/cybercore/ai-analyze` (AI-written summary/risk-score/remediation; optional `assessment` body to reuse a prior result, `includeVulnScan: true` to fold in passive checks)
- `POST /api/cybercore/assessment/save` (runs assessment + saves to scan history)
- `GET /api/cybercore/history?limit=20`
- `GET /api/cybercore/history/diff?target=https://example.com`

## Verifying and fixing findings
- `docs/manual-verification-guide.md` — how to manually confirm a flag (e.g. is a reflected
  marker actually in an executable HTML context) before reporting it.
- `docs/tool-usage-guide.md` — how to point sqlmap/Burp Suite/OWASP ZAP/Nikto at your
  authorized target for deeper confirmation, instead of building custom exploit code.
- `docs/remediation-guide.md` — concrete fix steps for every finding type this module flags.

## Security notes
- Add your Firebase ID-token verification / authorization middleware.
- Add audit logs on top of the built-in rate limiter if you need per-user quotas.
- Run with least privilege and network egress restrictions.
- Do not allow arbitrary scan arguments from clients.
- Nmap scan is limited to a TCP connect scan of common ports; no NSE scripts.
- Consider running scans from a separate, isolated worker rather than the public API process.
