# Aureon Medical — Health Info Module (Phase 1)

Based on the Medical Intelligence Blueprint. This is **Phase 1 only**: an informational
health-chat mode layered on Aureon's existing AI backend, with hard safety guardrails.
It is **not** the full blueprint (no RAG ingestion pipeline, no doctor-review dashboard,
no database schema from section 14 — those are much larger separate builds).

## What this is
A chat mode where the user can ask general health questions and get:
- A plain-language, non-diagnostic response (possibilities, not a diagnosis)
- General investigation/test explanations (not a specific panel to self-order)
- Clear "when to seek care now" guidance
- A reminder to confirm everything with a real clinician
- References to trusted sources by name where relevant (MoHFW, ICMR, WHO, NICE, etc.)

## What this is NOT
- Not a diagnosis engine. It will not say "you have X".
- Not a prescriber. It will not give a specific drug + dose + frequency.
- Not an IV fluid/rate selector.
- Not an admission/discharge or procedure-instruction tool.
- Not a substitute for the red-flag detector — if something urgent is detected, the
  emergency response fires BEFORE any AI call, every time.

## Files
- `medical/redFlags.js` — bilingual (English/Hindi/Hinglish) emergency pattern matching.
  Runs first, always. Covers cardiac, stroke, breathing, anaphylaxis, bleeding, seizure,
  altered consciousness, poisoning, dehydration, sepsis, trauma, obstetric emergencies,
  and suicidal crisis (routed to crisis helplines, not emergency-ambulance numbers).
- `medical/systemPrompt.js` — the assistant persona + hard rules + the blueprint's
  8-step patient workflow (intake → safety → summary → possibilities → tests →
  evidence → clinician-review framing → follow-up).
- `medical/sources.js` — trusted source registry (blueprint section 12) for citation hints.
- `medical/routes.js` — Express router: `/chat` (red-flag check → AI call → disclaimer),
  `/sources`, `/health`.
- `medical/auditLog.js` — minimal metadata-only log (timestamp + whether a red flag fired +
  which category). Does NOT log raw message text by default.

## Install in Aureon's backend
```js
const { router: medicalRouter, setAICallback } = require("./medical/routes");

// Wire to whatever Aureon's server.js already uses for chat (Gemini/Groq):
setAICallback(async (systemPrompt, userMessage, history) => {
  // Reuse your existing multi-provider call here, with systemPrompt as the system
  // instruction and userMessage/history as the conversation. Return the raw text.
  const result = await callGeminiWithModel(systemPrompt, userMessage, history);
  return result.text;
});

app.use("/api/medical", requireAuth, medicalRouter);
```

## Frontend integration notes
- Add a mode switch in the chat UI (e.g. a "Health Info" tab/toggle, same pattern as the
  existing provider selector).
- First use: show a one-time disclaimer/consent screen. Only send `consented: true` in
  the request body after the user accepts it — the backend rejects requests without it.
- Keep the disclaimer footer visible in the chat bubble UI, not just appended as plain text.
- The emergency response (`emergency: true` in the JSON) should render differently —
  a prominent red/urgent banner, not a normal chat bubble.

## What's deliberately NOT built yet (future phases, per the blueprint's own roadmap)
- Phase 2+: RAG ingestion of MoHFW/ICMR/WHO/NICE documents (OCR, chunking, vector index,
  licensing checks) — section 10 of the blueprint. Right now the AI only *names* trusted
  sources; it doesn't actually retrieve and cite exact passages from them.
- Doctor-review workflow / clinical advisor sign-off (section 0, 11).
- Database tables from section 14 (diseases, drug_interactions, lab_reference_ranges, etc.).
- Specialty-specific knowledge modules (MD/MS/DM/MCh — section 3).

Ship this phase, get real usage/feedback, then scope the next phase — the full blueprint
is a multi-month, clinician-reviewed project, not a single feature add.
