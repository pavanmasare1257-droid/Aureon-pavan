"use strict";
/**
 * Aureon WebQA — site crawler.
 * Same-origin only (guards.sameOrigin), bounded page count/depth, one browser
 * context reused across pages. For each page: HTTP status, console errors,
 * load time, a screenshot, and the forms found on it (for formTest.js to use).
 * Requires Playwright (`npm install playwright` in backend/webqa, then
 * `npx playwright install chromium` once — not run automatically; see README).
 */
const { sameOrigin } = require("./guards");

const DEFAULT_MAX_PAGES = 25;
const DEFAULT_MAX_DEPTH = 3;
const NAV_TIMEOUT_MS = 20000;

function bad(message, status = 400) { const e = new Error(message); e.status = status; return e; }

async function crawlSite(startUrl, opts = {}) {
  let chromium;
  try { ({ chromium } = require("playwright")); }
  catch { throw bad("Playwright isn't installed. Run: npm install playwright && npx playwright install chromium (inside backend/webqa).", 500); }

  const maxPages = Math.min(opts.maxPages || DEFAULT_MAX_PAGES, 100);
  const maxDepth = Math.min(opts.maxDepth || DEFAULT_MAX_DEPTH, 6);
  let start;
  try { start = new URL(startUrl); } catch { throw bad("Invalid start URL."); }
  if (!["http:", "https:"].includes(start.protocol)) throw bad("Only http/https URLs are supported.");

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ userAgent: "Aureon-WebQA/1.0 (authorized QA crawl)" });
  const pages = [];
  const visited = new Set([start.href]);
  const queue = [{ url: start.href, depth: 0 }];

  try {
    while (queue.length && pages.length < maxPages) {
      const { url, depth } = queue.shift();
      const page = await context.newPage();
      const consoleErrors = [];
      page.on("console", msg => { if (msg.type() === "error") consoleErrors.push(msg.text().slice(0, 300)); });
      page.on("pageerror", err => consoleErrors.push(("Uncaught: " + (err && err.message || String(err))).slice(0, 300)));

      const t0 = Date.now();
      let status = null, loadError = null, screenshotB64 = null, links = [], forms = [];
      try {
        const resp = await page.goto(url, { timeout: NAV_TIMEOUT_MS, waitUntil: "load" });
        status = resp ? resp.status() : null;
        await page.waitForTimeout(400); // let late console errors land
        const shot = await page.screenshot({ type: "jpeg", quality: 50 });
        screenshotB64 = shot.toString("base64");
        links = await page.$$eval("a[href]", as => as.map(a => a.href)).catch(() => []);
        forms = await page.$$eval("form", formsEls => formsEls.map((f, i) => ({
          index: i,
          action: f.action || null,
          method: (f.method || "get").toLowerCase(),
          submitText: (f.querySelector("button[type=submit],input[type=submit]") || {}).innerText
            || (f.querySelector("button[type=submit],input[type=submit]") || {}).value || null,
          fields: Array.from(f.querySelectorAll("input,textarea,select")).map(el => ({
            name: el.name || null, type: (el.type || el.tagName.toLowerCase()), placeholder: el.placeholder || null
          }))
        }))).catch(() => []);
      } catch (e) {
        loadError = (e && e.message || String(e)).slice(0, 300);
      }
      const loadMs = Date.now() - t0;

      pages.push({
        url, depth, status, loadError, loadMs,
        consoleErrors: consoleErrors.slice(0, 20),
        screenshotB64,
        formCount: forms.length,
        forms
      });

      if (depth < maxDepth) {
        for (const link of links) {
          if (!sameOrigin(link, start.href)) continue;
          const clean = link.split("#")[0];
          if (!visited.has(clean) && pages.length + queue.length < maxPages) {
            visited.add(clean);
            queue.push({ url: clean, depth: depth + 1 });
          }
        }
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
  return { startUrl: start.href, pagesCrawled: pages.length, pages };
}

module.exports = { crawlSite };
