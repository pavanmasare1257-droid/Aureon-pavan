"use strict";
/**
 * Minimal audit log — NOT a compliance-grade system. This logs metadata
 * (timestamp, whether a red flag fired, which category) to help you spot
 * safety issues during testing. It intentionally does NOT store the raw
 * message text by default, to avoid accumulating sensitive health data in
 * a plain file.
 *
 * For real use: move this to Firestore (Aureon already uses it for chat
 * history) with proper access control, encryption at rest, and a retention/
 * deletion policy — see blueprint section 11 (Quality & Safety Gates).
 */
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "data", "medical-audit-log.jsonl");

function ensureFile() {
  const dir = path.dirname(FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function logEvent({ userId = "unknown", emergency = false, matches = [] } = {}) {
  ensureFile();
  const entry = { ts: new Date().toISOString(), userId, emergency, matches };
  fs.appendFileSync(FILE, JSON.stringify(entry) + "\n");
}

module.exports = { logEvent, FILE };
