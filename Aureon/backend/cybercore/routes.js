"use strict";

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const {
  inspectHeaders, inspectTls, inspectDns, inspectCookies,
  inspectCors, inspectHttpMethods, runNmap, runAssessment
} = require("./scanner");
const { toMarkdown } = require("./report");
const rateLimit = require("./middleware/rateLimit");
const vulnScan = require("./vulnScan");
const { analyzeWithAI } = require("./aiAnalysis");
const history = require("./history");

/**
 * Optional: wire this to Aureon's existing AI call (Gemini/Groq in server.js)
 * for real AI-written analysis instead of local heuristics, e.g.:
 *   const { callGeminiWithModel } = require("../gemini"); // adjust to your actual export
 *   let callLLM = (prompt) => callGeminiWithModel(prompt).then(r => r.text);
 * Left null here so the module works standalone with no config.
 */
let callLLM = null;
function setAICallback(fn) { callLLM = fn; }

const router = express.Router();
router.use(express.json({ limit: "8kb" }));
router.use(rateLimit({ windowMs: 60_000, max: 20 })); // 20 requests/min/IP — tune as needed

function requireAuthorizationAck(req, res, next) {
  if (!req.body || req.body.authorized !== true) {
    return res.status(400).json({
      error: "Authorization acknowledgement required.",
      message: "Only assess systems you own or have explicit permission to test."
    });
  }
  next();
}

// Same ADMIN_KEY env var + constant-time comparison pattern as backend/doctor.js's admin
// routes — this is a standalone dashboard page, not part of the logged-in Aureon chat app,
// so it uses its own key instead of a Firebase ID token.
function requireAdminKey(req, res, next) {
  const key = process.env.ADMIN_KEY;
  if (!key) return res.status(503).json({ error: "Server pe ADMIN_KEY set nahi hai (Render > Environment)." });
  const got = String(req.headers["x-admin-key"] || "");
  const a = Buffer.from(got), b = Buffer.from(key);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ error: "Galat admin key." });
  }
  next();
}
router.use((req, res, next) => (req.path === "/dashboard" || req.path === "/health" ? next() : requireAdminKey(req, res, next)));

function handle(fn) {
  return async (req, res) => {
    try {
      const result = await fn(req.body.target);
      res.json({ ok: true, generatedAt: new Date().toISOString(), result });
    } catch (err) {
      res.status(err.status || 400).json({ ok: false, error: err.message || "Assessment failed." });
    }
  };
}

router.post("/headers", requireAuthorizationAck, handle(inspectHeaders));
router.post("/tls", requireAuthorizationAck, handle(inspectTls));
router.post("/dns", requireAuthorizationAck, handle(inspectDns));
router.post("/cookies", requireAuthorizationAck, handle(inspectCookies));
router.post("/cors", requireAuthorizationAck, handle(inspectCors));
router.post("/methods", requireAuthorizationAck, handle(inspectHttpMethods));
router.post("/nmap", requireAuthorizationAck, handle(runNmap));
router.post("/assessment", requireAuthorizationAck, handle(runAssessment));

// Full assessment, returned as a downloadable Markdown report instead of JSON
router.post("/assessment/report", requireAuthorizationAck, async (req, res) => {
  try {
    const result = await runAssessment(req.body.target);
    const md = toMarkdown(req.body.target, result);
    res.set("Content-Type", "text/markdown; charset=utf-8");
    res.set("Content-Disposition", "attachment; filename=\"cybercore-report.md\"");
    res.send(md);
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message || "Assessment failed." });
  }
});

// Passive vulnerability-surface scan (opt-in, extra requests beyond the base assessment)
router.post("/vuln-scan", requireAuthorizationAck, handle(t => vulnScan.runPassiveScan(t)));
router.post("/api-scan", requireAuthorizationAck, handle(t => vulnScan.checkApiSurface(t.includes("://") ? t : "https://" + t)));

// AI-assisted analysis of a prior assessment result. Body: { target, authorized, assessment: {...} }
router.post("/ai-analyze", requireAuthorizationAck, async (req, res) => {
  try {
    const assessment = req.body.assessment || await runAssessment(req.body.target);
    const vulnResult = req.body.includeVulnScan ? await vulnScan.runPassiveScan(req.body.target) : null;
    const combined = { ...assessment, vulnScan: vulnResult };
    const ai = await analyzeWithAI(combined, callLLM);
    res.json({ ok: true, generatedAt: new Date().toISOString(), ai });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message || "AI analysis failed." });
  }
});

// Full assessment + save to scan history
router.post("/assessment/save", requireAuthorizationAck, async (req, res) => {
  try {
    const result = await runAssessment(req.body.target);
    const saved = history.saveScan(req.body.target, result);
    res.json({ ok: true, saved });
  } catch (err) {
    res.status(err.status || 400).json({ ok: false, error: err.message || "Assessment failed." });
  }
});

router.get("/history", (req, res) => {
  const limit = Number(req.query.limit) || 20;
  res.json({ ok: true, scans: history.listScans({ limit }) });
});

router.get("/history/diff", (req, res) => {
  if (!req.query.target) return res.status(400).json({ ok: false, error: "target query param required." });
  const diff = history.diffLatestTwo(req.query.target);
  res.json({ ok: true, diff });
});

// Serve the dashboard directly from the backend — no separate port/server needed.
router.get("/dashboard", (_req, res) => {
  const f = path.join(__dirname, "dashboard.html");
  if (!fs.existsSync(f)) return res.status(404).send("dashboard.html missing");
  res.set("Content-Type", "text/html; charset=utf-8").send(fs.readFileSync(f, "utf8"));
});

router.get("/health", (_req, res) => {
  res.json({ ok: true, service: "Aureon CyberCore", version: "3.0.0" });
});

module.exports = { router, setAICallback };
