"use strict";
/**
 * Aureon CyberCore v3 — safe PASSIVE vulnerability-surface checks.
 * Every check is a single harmless GET request that only observes the
 * response. No exploitation, no data extraction, no multi-step attack chain.
 * Authorized/scope-approved targets only.
 */
const https = require("https");
const http = require("http");
const { URL } = require("url");

const TIMEOUT_MS = 8000;
const XSS_MARKER = "AureonXSSCheck_7f3a";

const SQL_ERROR_SIGNATURES = [
  [/you have an error in your sql syntax/i, "MySQL"],
  [/warning: mysqli?_/i, "MySQL"],
  [/unterminated quoted string/i, "SQLite/Generic"],
  [/pg_query\(\)|postgresql.*error/i, "PostgreSQL"],
  [/ora-\d{5}/i, "Oracle"],
  [/microsoft ole db provider for odbc drivers/i, "MSSQL/ODBC"],
  [/sqlstate\[/i, "Generic SQL (PDO)"]
];

const OUTDATED_SERVER_PATTERNS = [
  [/Apache\/2\.2(\.|$)/, "Apache 2.2 is end-of-life — check for newer version + known CVEs."],
  [/Apache\/1\./, "Apache 1.x is extremely outdated."],
  [/nginx\/0\.|nginx\/1\.[0-9]\./, "Old nginx release — verify against current CVE list."],
  [/PHP\/5\./, "PHP 5.x reached end-of-life — check for newer version."],
  [/PHP\/7\.[0-3]\b/, "PHP 7.0-7.3 reached end-of-life."],
  [/OpenSSL\/0\.9|OpenSSL\/1\.0\.0/, "Very old OpenSSL — likely has multiple known CVEs."]
];

const STACK_TRACE_SIGNS = [
  "Traceback (most recent call last)", "at Object.<anonymous>", "Whitelabel Error Page",
  "Fatal error:", "Warning: include(", "System.Exception", "NullPointerException"
];

function get(urlStr) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlStr);
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, {
      method: "GET", timeout: TIMEOUT_MS,
      headers: { "User-Agent": "Aureon-CyberCore/3.0 (authorized passive check)" }
    }, res => {
      let body = "";
      res.on("data", d => { if (body.length < 200_000) body += d.toString(); });
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on("timeout", () => req.destroy(new Error("Request timed out.")));
    req.on("error", reject);
    req.end();
  });
}

function checkServerBanner(headers) {
  const server = headers["server"] || "";
  const powered = headers["x-powered-by"] || "";
  const findings = OUTDATED_SERVER_PATTERNS
    .filter(([re]) => re.test(server) || re.test(powered))
    .map(([, note]) => note);
  return { server: server || null, poweredBy: powered || null, findings };
}

function checkDebugDisclosure(body) {
  const matched = STACK_TRACE_SIGNS.filter(s => body.includes(s));
  return { debugInfoExposed: matched.length > 0, matched };
}

async function checkReflectedXss(urlStr, param = "q") {
  const sep = urlStr.includes("?") ? "&" : "?";
  const testUrl = `${urlStr}${sep}${param}=${encodeURIComponent(XSS_MARKER)}`;
  try {
    const { status, body } = await get(testUrl);
    const reflected = body.includes(XSS_MARKER);
    return {
      url: testUrl, status, reflected,
      note: reflected
        ? "Reflected raw in response body — verify manually whether it lands in an executable HTML context."
        : "Marker not reflected unescaped on this parameter/path."
    };
  } catch (e) {
    return { url: testUrl, error: e.message };
  }
}

async function checkSqlErrorSignature(urlStr, param = "id") {
  const sep = urlStr.includes("?") ? "&" : "?";
  const testUrl = `${urlStr}${sep}${param}='`;
  try {
    const { status, body } = await get(testUrl);
    const hits = SQL_ERROR_SIGNATURES.filter(([re]) => re.test(body)).map(([, name]) => name);
    return {
      url: testUrl, status,
      possibleInjectionPoint: hits.length > 0,
      matchedDbSignatures: hits,
      note: "Error-based detection only — does NOT confirm exploitability. Validate manually and responsibly."
    };
  } catch (e) {
    return { url: testUrl, error: e.message };
  }
}

/** Lightweight API-surface checks: verbose errors, missing rate-limit hints, CORS already covered elsewhere. */
async function checkApiSurface(urlStr) {
  try {
    const { status, headers, body } = await get(urlStr);
    const debug = checkDebugDisclosure(body);
    const hasRateLimitHeaders = Boolean(headers["x-ratelimit-limit"] || headers["ratelimit-limit"]);
    return {
      url: urlStr, status,
      debugInfoExposed: debug.debugInfoExposed,
      rateLimitHeadersPresent: hasRateLimitHeaders,
      note: hasRateLimitHeaders
        ? "Rate-limit headers observed."
        : "No rate-limit headers observed — doesn't prove absence of rate limiting, just that it isn't advertised."
    };
  } catch (e) {
    return { url: urlStr, error: e.message };
  }
}

async function runPassiveScan(target, { xssParam = "q", sqliParam = "id" } = {}) {
  const urlStr = target.includes("://") ? target : "https://" + target;
  let headers, body;
  try {
    const r = await get(urlStr);
    headers = r.headers; body = r.body;
  } catch (e) {
    return { url: urlStr, error: e.message };
  }
  const [xss, sqli] = await Promise.all([
    checkReflectedXss(urlStr, xssParam),
    checkSqlErrorSignature(urlStr, sqliParam)
  ]);
  return {
    url: urlStr,
    serverBanner: checkServerBanner(headers),
    debugDisclosure: checkDebugDisclosure(body),
    reflectedXss: xss,
    sqlErrorSignature: sqli,
    note: "All checks above are passive/non-destructive indicators, not confirmed vulnerabilities."
  };
}

module.exports = {
  checkServerBanner, checkDebugDisclosure, checkReflectedXss,
  checkSqlErrorSignature, checkApiSurface, runPassiveScan
};
