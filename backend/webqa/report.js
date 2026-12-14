"use strict";
/** Turn a crawlSite() result into a readable Markdown report (screenshots omitted — too heavy for Markdown). */
function toMarkdown(result) {
  const lines = [];
  lines.push(`# Aureon WebQA — Crawl Report`);
  lines.push(``);
  lines.push(`**Start URL:** ${result.startUrl}  `);
  lines.push(`**Pages crawled:** ${result.pagesCrawled}  `);
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push(``);

  const broken = result.pages.filter(p => p.loadError || (p.status && p.status >= 400));
  const slow = result.pages.filter(p => p.loadMs > 4000);
  const withErrors = result.pages.filter(p => p.consoleErrors.length);
  const withForms = result.pages.filter(p => p.formCount > 0);

  lines.push(`## Summary`);
  lines.push(`- Broken pages (4xx/5xx or failed to load): ${broken.length}`);
  lines.push(`- Slow pages (>4s): ${slow.length}`);
  lines.push(`- Pages with console/JS errors: ${withErrors.length}`);
  lines.push(`- Pages with forms: ${withForms.length}`);
  lines.push(``);

  if (broken.length) {
    lines.push(`## 🔴 Broken pages`);
    for (const p of broken) lines.push(`- ${p.url} — ${p.loadError ? "load error: " + p.loadError : "HTTP " + p.status}`);
    lines.push(``);
  }
  if (slow.length) {
    lines.push(`## 🐢 Slow pages`);
    for (const p of slow) lines.push(`- ${p.url} — ${p.loadMs} ms`);
    lines.push(``);
  }
  if (withErrors.length) {
    lines.push(`## ⚠️ Console/JS errors`);
    for (const p of withErrors) {
      lines.push(`- ${p.url}`);
      for (const e of p.consoleErrors.slice(0, 5)) lines.push(`    - ${e}`);
    }
    lines.push(``);
  }
  if (withForms.length) {
    lines.push(`## 📝 Forms found (not auto-submitted here — use /form-test per form)`);
    for (const p of withForms) {
      lines.push(`- ${p.url}: ${p.formCount} form(s)`);
      p.forms.forEach(f => lines.push(`    - #${f.index}: ${f.method.toUpperCase()} ${f.action || "(same page)"}, submit="${f.submitText || "?"}", ${f.fields.length} field(s)`));
    }
    lines.push(``);
  }

  lines.push(`## All pages`);
  for (const p of result.pages) {
    lines.push(`- ${p.url} — HTTP ${p.status ?? "?"}, ${p.loadMs}ms, ${p.consoleErrors.length} error(s), ${p.formCount} form(s)`);
  }
  lines.push(``);
  lines.push(`---`);
  lines.push(`_Automated QA crawl on authorized scope only. Screenshots are available via the JSON response (base64 JPEG per page), not included in this Markdown report._`);
  return lines.join("\n");
}

module.exports = { toMarkdown };
