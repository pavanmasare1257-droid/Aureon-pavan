"use strict";
/**
 * Aureon WebQA — form tester.
 * Fills a form with harmless placeholder data and submits it, then reports what
 * happened (navigated OK / error page / validation errors shown / no visible change).
 * NEVER submits a form that looks destructive (delete/cancel/unsubscribe) or
 * sensitive (password/payment/OTP fields) — those are reported, not acted on.
 */
const { looksDestructive, looksSensitive, SAFE_FILL } = require("./guards");

function bad(message, status = 400) { const e = new Error(message); e.status = status; return e; }

async function testForm(pageUrl, formIndex, opts = {}) {
  let chromium;
  try { ({ chromium } = require("playwright")); }
  catch { throw bad("Playwright isn't installed. Run: npm install playwright && npx playwright install chromium (inside backend/webqa).", 500); }

  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ userAgent: "Aureon-WebQA/1.0 (authorized QA crawl)" });
    await page.goto(pageUrl, { timeout: 20000, waitUntil: "load" });
    const forms = await page.$$("form");
    const form = forms[formIndex];
    if (!form) throw bad(`No form at index ${formIndex} on this page.`, 404);

    const fieldsMeta = await form.$$eval("input,textarea,select", els => els.map(el => ({
      name: el.name || null, type: (el.type || el.tagName.toLowerCase()), placeholder: el.placeholder || null
    })));
    const submitBtn = await form.$("button[type=submit],input[type=submit]");
    const submitText = submitBtn ? await submitBtn.innerText().catch(() => "") : "";
    const actionUrl = await form.evaluate(f => f.action || null).catch(() => null);

    if (looksDestructive(submitText, actionUrl) && !opts.allowDestructive) {
      return { tested: false, reason: "Looks like a destructive/irreversible action (delete/cancel/unsubscribe) — not auto-submitted.", submitText, actionUrl };
    }
    if (looksSensitive(fieldsMeta)) {
      return { tested: false, reason: "Form has a password/payment/OTP-type field — not auto-submitted with fake data.", fields: fieldsMeta };
    }

    const elHandles = await form.$$("input,textarea,select");
    for (let i = 0; i < elHandles.length; i++) {
      const el = elHandles[i];
      const meta = fieldsMeta[i];
      const tag = await el.evaluate(e => e.tagName.toLowerCase());
      try {
        if (tag === "select") {
          const opts2 = await el.$$eval("option", os => os.map(o => o.value).filter(Boolean));
          if (opts2.length) await el.selectOption(opts2[0]);
        } else if (meta.type === "checkbox" || meta.type === "radio") {
          await el.check().catch(() => {});
        } else if (meta.type === "hidden" || meta.type === "submit" || meta.type === "button") {
          // leave as-is
        } else {
          const fillValue = SAFE_FILL[meta.type] || SAFE_FILL.text;
          await el.fill(fillValue).catch(() => {});
        }
      } catch { /* best-effort per field */ }
    }

    const beforeUrl = page.url();
    let navError = null;
    try {
      await Promise.all([
        page.waitForNavigation({ timeout: 8000, waitUntil: "load" }).catch(() => null),
        submitBtn ? submitBtn.click() : form.evaluate(f => f.submit())
      ]);
    } catch (e) { navError = (e && e.message || String(e)).slice(0, 200); }
    await page.waitForTimeout(500);
    const afterUrl = page.url();
    const bodyText = await page.evaluate(() => document.body.innerText.slice(0, 2000)).catch(() => "");
    const looksLikeError = /error|something went wrong|failed|invalid/i.test(bodyText.slice(0, 500));

    return {
      tested: true,
      navigated: afterUrl !== beforeUrl,
      beforeUrl, afterUrl, navError,
      looksLikeErrorAfterSubmit: looksLikeError,
      note: "Verify manually — 'looksLikeErrorAfterSubmit' is a crude text match, not a confirmed failure."
    };
  } finally {
    await browser.close();
  }
}

module.exports = { testForm };
