# This copy is already wired into Aureon's server.js

Unlike the standalone CyberCore zip, this copy is already:
1. Mounted at `/api/cybercore`, behind the same `verifyAuth` Firebase middleware as the
   rest of Aureon's API (see server.js, right after the `/api/security` mount).
2. Wired to Aureon's existing AI entry point for `/ai-analyze` — `setCyberCoreAI()` calls
   `llm-text.js`'s `text(prompt, opts)`, so no new API key or config is needed.

`CYBERCORE-README.md` (the original standalone README) still describes every endpoint and
the dashboard — just ignore its "Install" section, that part's already done here.

Scan history currently writes to `backend/cybercore/data/scan-history.json` — same caveat
as the original README: fine for low volume on one Render instance, move to Firestore
(this repo already uses it everywhere else — see `persist.js`) if you want it to survive
redeploys or scale to multiple instances.
