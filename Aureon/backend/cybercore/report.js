"use strict";
/** Turn a runAssessment() result into a readable Markdown report. */
function toMarkdown(target, result) {
  const lines = [];
  lines.push(`# Aureon CyberCore — Assessment Report`);
  lines.push(``);
  lines.push(`**Target:** ${target}  `);
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push(``);
  lines.push(`## Risk Summary`);
  lines.push(`- Score: ${result.summary.riskScore}`);
  lines.push(`- Level: **${result.summary.riskLevel.toUpperCase()}**`);
  if (result.summary.reasons.length) {
    lines.push(`- Reasons:`);
    for (const r of result.summary.reasons) lines.push(`  - ${r}`);
  }
  lines.push(``);
  lines.push(`## HTTP Security Headers`);
  for (const c of result.headers.checks || []) {
    lines.push(`- ${c.present ? "✅" : "⚠️"} ${c.name}: ${c.value || "missing"}`);
  }
  lines.push(``);
  lines.push(`## TLS`);
  if (result.tls && !result.tls.error) {
    lines.push(`- Protocol: ${result.tls.protocol}${result.tls.weakProtocol ? " (weak)" : ""}`);
    lines.push(`- Cert expires: ${result.tls.certificate.validTo} (${result.tls.certificate.daysUntilExpiry} days left)`);
  } else {
    lines.push(`- Error/skipped: ${result.tls?.error || "n/a"}`);
  }
  lines.push(``);
  lines.push(`## Cookies`);
  for (const c of (result.cookies?.cookies || [])) {
    lines.push(`- ${c.name}: Secure=${c.secure} HttpOnly=${c.httpOnly} SameSite=${c.sameSite}${c.flaggedInsecure ? " ⚠️" : ""}`);
  }
  lines.push(``);
  lines.push(`## CORS`);
  lines.push(`- Access-Control-Allow-Origin: ${result.cors?.allowOrigin || "none observed"}`);
  for (const f of (result.cors?.findings || [])) lines.push(`- ⚠️ [${f.severity}] ${f.issue}`);
  lines.push(``);
  lines.push(`## HTTP Methods`);
  lines.push(`- Allowed: ${(result.methods?.allowedMethods || []).join(", ") || "not advertised"}`);
  if ((result.methods?.riskyMethodsExposed || []).length) {
    lines.push(`- ⚠️ Risky methods exposed: ${result.methods.riskyMethodsExposed.join(", ")}`);
  }
  lines.push(``);
  lines.push(`---`);
  lines.push(`_Preliminary defensive review only. No exploit attempts were made. Validate manually before acting._`);
  return lines.join("\n");
}

module.exports = { toMarkdown };
