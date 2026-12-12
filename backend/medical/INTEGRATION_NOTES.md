# Integration checklist — Aureon Medical (Phase 1)

- [ ] Copy `medical/` into the existing backend repository.
- [ ] Wire `setAICallback()` to Aureon's existing Gemini/Groq call (see README snippet).
- [ ] Mount `/api/medical` behind the same auth middleware as the rest of Aureon's API.
- [ ] Add a "Health Info" mode toggle in the chat UI (`www/app.js` or wherever the provider
      selector lives) — send `mode: "medical"` style flag so the frontend knows to call
      `/api/medical/chat` instead of the normal `/api/chat`.
- [ ] Build the one-time disclaimer/consent screen. Store the consent flag client-side
      (or server-side per user, matching how Aureon already tracks per-user state) and send
      `consented: true` on every request once accepted.
- [ ] Style the emergency response distinctly in the UI — don't let it render as a normal
      chat bubble. Suggest a persistent red banner + the matched category.
- [ ] If you want audit logs to actually persist across Render restarts (the free tier's
      filesystem is ephemeral), move `auditLog.js` to Firestore instead of a local file —
      same pattern as Aureon's existing chat-history storage.
- [ ] Test the red-flag detector against real phrasing your users actually type (Hindi/
      Hinglish spelling varies a lot) — the patterns in `redFlags.js` are a starting set,
      not exhaustive. Add more patterns as you see real misses.
- [ ] Have at least one person with relevant medical knowledge sanity-check the system
      prompt's behavior on a handful of test questions before any real users see this.

## Suggested next phase (only after Phase 1 is live and tested)
1. Pick ONE narrow disease/topic area and build a real RAG pipeline for it (ingest the
   actual MoHFW STG PDF for that topic, chunk it, cite exact sections) rather than starting
   all specialties at once.
2. Add the `citations`/`documents` database tables (blueprint section 14) only once you
   have real ingested content to store.
3. Add a lightweight "flag this response" button so real usage feeds back into fixing the
   system prompt / red-flag list over time.
