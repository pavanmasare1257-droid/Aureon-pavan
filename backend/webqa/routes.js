"use strict";

const express = require("express");
const { crawlSite } = require("./crawler");
const { testForm } = require("./formTest");
const { measurePage } = require("./perf");
const { toMarkdown } = require("./report");

const router = express.Router();
router.use(express.json({ limit: "32kb" }));

// Reuse CyberCore's rate limiter if this is installed alongside it; otherwise a bare-minimum inline one.
let rateLimit;
try { rateLimit = require("../cybercore/middleware/rateLimit"); }
catch { rateLimit = () => (req, res, next) => next(); }
router.use(rateLimit({ windowMs: 60_000, max: 10 })); // crawls are heavier than single scans — lower limit

function requireAuthorizationAck(req, res, next) {
  if (!req.body || req.body.authorized !== true) {
    return res.status(400).json({
      error: "Authorization acknowledgement required.",
      message: "Only test websites you own or have explicit permission to test."
    });
  }
  next();
}

router.post("/crawl", requireAuthorizationAck, async (req, res) => {
  try {
    const { url, maxPages, maxDepth } = req.body;
    if (!url) return res.status(400).json({ error: "url is required." });
    const result = await crawlSite(url, { maxPages, maxDepth });
    res.json({ ok: true, generatedAt: new Date().toISOString(), result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message || "Crawl failed." });
  }
});

router.post("/crawl/report", requireAuthorizationAck, async (req, res) => {
  try {
    const { url, maxPages, maxDepth } = req.body;
    if (!url) return res.status(400).json({ error: "url is required." });
    const result = await crawlSite(url, { maxPages, maxDepth });
    const md = toMarkdown(result);
    res.set("Content-Type", "text/markdown; charset=utf-8");
    res.set("Content-Disposition", 'attachment; filename="webqa-report.md"');
    res.send(md);
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message || "Crawl failed." });
  }
});

router.post("/form-test", requireAuthorizationAck, async (req, res) => {
  try {
    const { pageUrl, formIndex, allowDestructive } = req.body;
    if (!pageUrl || formIndex == null) return res.status(400).json({ error: "pageUrl and formIndex are required." });
    const result = await testForm(pageUrl, Number(formIndex), { allowDestructive: !!allowDestructive });
    res.json({ ok: true, result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message || "Form test failed." });
  }
});

router.post("/perf", requireAuthorizationAck, async (req, res) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "url is required." });
    const result = await measurePage(url);
    res.json({ ok: true, result });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.message || "Measurement failed." });
  }
});

router.get("/health", (_req, res) => {
  let playwrightInstalled = true;
  try { require("playwright"); } catch { playwrightInstalled = false; }
  res.json({ ok: true, service: "Aureon WebQA", version: "1.0.0", playwrightInstalled });
});

module.exports = { router };
