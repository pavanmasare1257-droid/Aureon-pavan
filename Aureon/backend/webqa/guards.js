"use strict";
/** Safety guards shared by crawler.js and formTest.js. */

const DESTRUCTIVE_WORDS = [
  "delete", "remove", "unsubscribe", "cancel", "deactivate", "close account",
  "terminate", "wipe", "destroy", "purge", "revoke"
];

/** Only ever follow links/submit forms on the SAME origin as the authorized target. */
function sameOrigin(url, originUrl) {
  try { return new URL(url).origin === new URL(originUrl).origin; } catch { return false; }
}

/** A form/button whose visible text or action URL suggests a destructive, one-way action. */
function looksDestructive(text, actionUrl) {
  const hay = `${text || ""} ${actionUrl || ""}`.toLowerCase();
  return DESTRUCTIVE_WORDS.some(w => hay.includes(w));
}

/** Never submit a login/payment/password form with made-up credentials — report it, don't act on it. */
function looksSensitive(fields) {
  const names = fields.map(f => `${f.name || ""} ${f.type || ""} ${f.placeholder || ""}`.toLowerCase()).join(" ");
  return /password|credit.?card|card.?number|cvv|cvc|ssn|otp|routing.?number/.test(names);
}

const SAFE_FILL = {
  text: "QA Test",
  email: "qa-test@example.com",
  tel: "5555550123",
  number: "1",
  search: "test",
  url: "https://example.com",
  textarea: "Automated QA test input — please ignore."
};

module.exports = { sameOrigin, looksDestructive, looksSensitive, SAFE_FILL, DESTRUCTIVE_WORDS };
