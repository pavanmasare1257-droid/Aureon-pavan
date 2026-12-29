"use strict";
/** Aureon WebQA — page load performance, using the browser's own Navigation Timing API. */

function bad(message, status = 400) { const e = new Error(message); e.status = status; return e; }

async function measurePage(pageUrl) {
  let chromium;
  try { ({ chromium } = require("playwright")); }
  catch { throw bad("Playwright isn't installed. Run: npm install playwright && npx playwright install chromium (inside backend/webqa).", 500); }

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage();
    const t0 = Date.now();
    const resp = await page.goto(pageUrl, { timeout: 20000, waitUntil: "load" });
    const wallClockMs = Date.now() - t0;
    const timing = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      if (!nav) return null;
      return {
        ttfbMs: Math.round(nav.responseStart - nav.requestStart),
        domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd - nav.startTime),
        loadEventMs: Math.round(nav.loadEventEnd - nav.startTime),
        transferSizeBytes: nav.transferSize || null
      };
    }).catch(() => null);
    const resourceSizes = await page.evaluate(() =>
      performance.getEntriesByType("resource").reduce((sum, r) => sum + (r.transferSize || 0), 0)
    ).catch(() => null);

    return {
      url: pageUrl, status: resp ? resp.status() : null, wallClockMs, timing,
      totalResourceBytes: resourceSizes,
      note: "wallClockMs includes Playwright overhead; timing.* comes from the browser's own Navigation Timing API and is more representative of a real user's experience."
    };
  } finally {
    await browser.close();
  }
}

module.exports = { measurePage };
