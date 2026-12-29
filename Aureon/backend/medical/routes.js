"use strict";

const express = require("express");
const { detectRedFlags, buildEmergencyResponse } = require("./redFlags");
const { MEDICAL_SYSTEM_PROMPT } = require("./systemPrompt");
const { sourcesHint } = require("./sources");
const { logEvent } = require("./auditLog");

const router = express.Router();
router.use(express.json({ limit: "16kb" }));

const DISCLAIMER_FOOTER =
  "\n\n---\n_Yeh general health information hai, medical diagnosis ya prescription nahi. " +
  "Apni actual health situation ke liye qualified doctor se confirm zaroor karein._";

/**
 * Wire this to Aureon's existing multi-provider AI call (the same function
 * server.js already uses for regular chat — callGeminiWithModel/callGroq/etc.)
 *   setAICallback(async (systemPrompt, userMessage, history) => { ...return text... });
 * Left null so this module fails loudly instead of silently if not configured.
 */
let callLLM = null;
function setAICallback(fn) { callLLM = fn; }

router.post("/chat", async (req, res) => {
  const { message, history = [], consented } = req.body || {};

  if (!consented) {
    return res.status(400).json({
      error: "consent_required",
      message: "Health Info mode ke pehli baar use se pehle, ek chhota disclaimer accept karna zaroori hai (ye AI diagnosis/prescription nahi deta, aur aapki health data store karne ke liye consent chahiye)."
    });
  }

  if (!message || typeof message !== "string" || message.length > 4000) {
    return res.status(400).json({ error: "invalid_message", message: "Message required (max 4000 chars)." });
  }

  // 1. Red-flag check — runs before anything else, no AI call needed for this part.
  const { flagged, matches } = detectRedFlags(message);
  if (flagged) {
    const emergency = buildEmergencyResponse(matches);
    logEvent({ userId: req.body.userId, emergency: true, matches });
    return res.json({
      ok: true,
      emergency: true,
      isCrisis: emergency.isCrisis,
      reply: emergency.message,
      matches: emergency.matches
    });
  }

  // 2. Normal path — call the wired AI with the medical system prompt.
  if (typeof callLLM !== "function") {
    return res.status(500).json({
      error: "ai_not_configured",
      message: "setAICallback() hasn't been wired to Aureon's AI backend yet — see INTEGRATION_NOTES.md."
    });
  }

  try {
    const fullSystemPrompt = `${MEDICAL_SYSTEM_PROMPT}\n\nTrusted sources you may reference by name (do not invent others):\n${sourcesHint()}`;
    const raw = await callLLM(fullSystemPrompt, message, history);
    logEvent({ userId: req.body.userId, emergency: false, matches: [] });
    res.json({ ok: true, emergency: false, reply: `${raw}${DISCLAIMER_FOOTER}` });
  } catch (err) {
    res.status(502).json({ error: "ai_call_failed", message: err.message || "AI call failed." });
  }
});

router.get("/sources", (_req, res) => {
  res.json({ ok: true, sources: require("./sources").TRUSTED_SOURCES });
});

router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "Aureon Medical Info (Phase 1)", aiConfigured: typeof callLLM === "function" });
});

module.exports = { router, setAICallback };
