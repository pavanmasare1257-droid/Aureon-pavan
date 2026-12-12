# Integration checklist for Aureon (v3)

- [ ] Copy `cybercore/` into the existing backend repository (replacing v1/v2 if present).
- [ ] Update your mount code — `routes.js` now exports `{ router, setAICallback }`, not a bare router:
  ```js
  const { router: cyberCoreRouter, setAICallback } = require("./cybercore/routes");
  app.use("/api/cybercore", require("./middleware/requireAuth"), cyberCoreRouter);
  ```
- [ ] (Optional) Wire `setAICallback()` to Aureon's existing Gemini/Groq call for real AI-written
      findings instead of local heuristic scoring.
- [ ] Mount `/api/cybercore` behind verified authentication (Firebase ID token, if Aureon uses Firebase).
- [ ] `vulnScan.js` checks send 1-2 extra probe requests per scan — keep them opt-in (`/vuln-scan`,
      not part of the default `/assessment`) unless you want them on every scan.
- [ ] History currently writes to a local JSON file (`cybercore/data/scan-history.json`) — fine for a
      single Render instance; move to Firestore (Aureon already uses it for chat history) if you scale
      to multiple instances or want per-user scan history.
- [ ] Add audit logging if you need to know which authenticated user ran which scan.
- [ ] Serve `dashboard.html` only to authenticated users.
- [ ] Test first against a local intentionally vulnerable training lab you control.
- [ ] If deployed on Render, redeploy after backend changes.

## Suggested next engineering phase
1. Add ownership verification / allowlisted assets per authenticated user.
2. Run Nmap from an isolated worker with egress restrictions.
3. Integrate OWASP ZAP baseline scans for passive web checks.
4. Move scan history to Firestore (per-user, matching existing chat-history pattern) + signed PDF reports.
5. Add tests and CI before production use.
