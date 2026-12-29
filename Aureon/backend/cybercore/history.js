"use strict";
/**
 * Minimal scan-history store — appends to a local JSON file.
 *
 * This is fine for a single Render instance / low volume. For production,
 * swap this for Firestore (Aureon already uses Firestore for chat history —
 * reuse the same pattern: one doc per scan under users/{uid}/scans/{scanId}).
 */
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "data", "scan-history.json");
const MAX_ENTRIES = 200;

function ensureFile() {
  const dir = path.dirname(FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, "[]");
}

function loadAll() {
  ensureFile();
  try {
    return JSON.parse(fs.readFileSync(FILE, "utf8"));
  } catch {
    return [];
  }
}

function saveScan(target, result) {
  ensureFile();
  const all = loadAll();
  all.push({ target, generatedAt: new Date().toISOString(), riskLevel: result?.summary?.riskLevel || null, result });
  while (all.length > MAX_ENTRIES) all.shift();
  fs.writeFileSync(FILE, JSON.stringify(all, null, 2));
  return all[all.length - 1];
}

function listScans({ limit = 20 } = {}) {
  const all = loadAll();
  return all.slice(-limit).reverse().map(({ target, generatedAt, riskLevel }) => ({ target, generatedAt, riskLevel }));
}

function diffLatestTwo(target) {
  const all = loadAll().filter(s => s.target === target);
  if (all.length < 2) return null;
  const [prev, curr] = all.slice(-2);
  const prevMissing = new Set((prev.result?.headers?.checks || []).filter(c => !c.present).map(c => c.name));
  const currMissing = new Set((curr.result?.headers?.checks || []).filter(c => !c.present).map(c => c.name));
  const newlyMissing = [...currMissing].filter(h => !prevMissing.has(h));
  const fixed = [...prevMissing].filter(h => !currMissing.has(h));
  return {
    target, from: prev.generatedAt, to: curr.generatedAt,
    riskLevelChange: `${prev.riskLevel || "?"} -> ${curr.riskLevel || "?"}`,
    newlyMissingHeaders: newlyMissing, fixedHeaders: fixed
  };
}

module.exports = { saveScan, listScans, diffLatestTwo };
