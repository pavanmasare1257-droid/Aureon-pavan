"use strict";
/**
 * Aureon CyberCore v2 — scanner engine
 * Defensive / authorized assessment only. No exploit execution.
 */

const https = require("https");
const http = require("http");
const tls = require("tls");
const dns = require("dns").promises;
const { URL } = require("url");
const { spawn } = require("child_process");
const net = require("net");

const TIMEOUT_MS = 8000;
const WEAK_TLS_PROTOCOLS = new Set(["TLSv1", "TLSv1.1", "SSLv3", "SSLv2"]);

function bad(message, status = 400) {
  const e = new Error(message);
  e.status = status;
  return e;
}

function parseTarget(input, requireHostOnly = false) {
  if (typeof input !== "string" || input.length > 2048) throw bad("Target must be a valid URL or hostname.");
  let url;
  try {
    url = input.includes("://") ? new URL(input) : new URL("https://" + input);
  } catch {
    throw bad("Invalid target format.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw bad("Only HTTP and HTTPS targets are supported.");
  if (url.username || url.password) throw bad("Credentials in target URLs are not allowed.");
  if (url.port && (!/^\d+$/.test(url.port) || Number(url.port) < 1 || Number(url.port) > 65535)) throw bad("Invalid port.");
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!hostname || hostname === "localhost" || hostname.endsWith(".localhost")) {
    throw bad("Localhost targets are blocked by this default configuration.");
  }
  if (hostname.includes("%") || hostname.includes("/") || hostname.includes("\\")) throw bad("Invalid hostname.");
  if (requireHostOnly && (url.pathname !== "/" || url.search || url.hash)) {
    throw bad("Nmap accepts only a hostname or IP address, not a URL path.");
  }
  return { url, hostname };
}

function doRequest(url, method, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, {
      method,
      timeout: TIMEOUT_MS,
      headers: {
        "User-Agent": "Aureon-CyberCore/2.0 (authorized defensive assessment)",
        "Range": "bytes=0-0",
        ...extraHeaders
      }
    }, res => {
      res.resume();
      resolve({ statusCode: res.statusCode, headers: res.headers });
    });
    req.on("timeout", () => req.destroy(new Error("Request timed out.")));
    req.on("error", reject);
    req.end();
  });
}

// ---------- HTTP security headers ----------
async function inspectHeaders(target) {
  const { url } = parseTarget(target);
  const { statusCode, headers } = await doRequest(url, "GET");
  const checks = [
    ["strict-transport-security", "HSTS"],
    ["content-security-policy", "Content Security Policy"],
    ["x-content-type-options", "X-Content-Type-Options"],
    ["x-frame-options", "X-Frame-Options"],
    ["referrer-policy", "Referrer-Policy"],
    ["permissions-policy", "Permissions-Policy"]
  ].map(([key, label]) => ({
    name: label,
    present: Boolean(headers[key]),
    value: headers[key] || null,
    severity: headers[key] ? "info" : (key === "strict-transport-security" && url.protocol !== "https:" ? "info" : "low")
  }));
  const serverDisclosure = Boolean(headers.server || headers["x-powered-by"]);
  return {
    target: url.origin, statusCode, checks,
    serverHeaderDisclosure: serverDisclosure,
    disclosedHeaders: { server: headers.server || null, poweredBy: headers["x-powered-by"] || null },
    note: "Header presence alone does not prove a vulnerability. Review policy values for correctness."
  };
}

// ---------- Cookie flags ----------
async function inspectCookies(target) {
  const { url } = parseTarget(target);
  const { headers } = await doRequest(url, "GET");
  const raw = headers["set-cookie"] || [];
  const cookies = raw.map(c => {
    const parts = c.split(";").map(p => p.trim());
    const [nameValue] = parts;
    const lower = parts.map(p => p.toLowerCase());
    return {
      name: nameValue.split("=")[0],
      secure: lower.includes("secure"),
      httpOnly: lower.includes("httponly"),
      sameSite: (parts.find(p => p.toLowerCase().startsWith("samesite=")) || "SameSite=None (default)").split("=")[1] || "None",
      flaggedInsecure: !lower.includes("secure") || !lower.includes("httponly")
    };
  });
  return {
    target: url.origin,
    cookieCount: cookies.length,
    cookies,
    note: cookies.length ? "Review flagged cookies for Secure/HttpOnly/SameSite." : "No Set-Cookie headers observed on this request."
  };
}

// ---------- CORS ----------
async function inspectCors(target) {
  const { url } = parseTarget(target);
  const probeOrigin = "https://aureon-cybercore-probe.invalid";
  const { headers } = await doRequest(url, "GET", { Origin: probeOrigin });
  const allowOrigin = headers["access-control-allow-origin"] || null;
  const allowCreds = headers["access-control-allow-credentials"] || null;
  const wildcardWithCreds = allowOrigin === "*" && allowCreds === "true";
  const reflectsArbitraryOrigin = allowOrigin === probeOrigin;
  return {
    target: url.origin,
    allowOrigin, allowCredentials: allowCreds,
    findings: [
      wildcardWithCreds ? { severity: "high", issue: "Wildcard ACAO combined with allow-credentials: true is invalid per spec but misconfigurations do occur; verify." } : null,
      reflectsArbitraryOrigin ? { severity: "medium", issue: "Server appears to reflect an arbitrary Origin header back in Access-Control-Allow-Origin." } : null
    ].filter(Boolean),
    note: "CORS misconfigurations matter most when combined with credentialed requests or sensitive endpoints."
  };
}

// ---------- HTTP methods ----------
async function inspectHttpMethods(target) {
  const { url } = parseTarget(target);
  const { statusCode, headers } = await doRequest(url, "OPTIONS");
  const allow = (headers["allow"] || "").split(",").map(m => m.trim().toUpperCase()).filter(Boolean);
  const risky = allow.filter(m => ["TRACE", "PUT", "DELETE", "CONNECT"].includes(m));
  return {
    target: url.origin, statusCode, allowedMethods: allow,
    riskyMethodsExposed: risky,
    note: "A risky method appearing here only means the server advertises it; confirm it's actually reachable and intended before flagging as a finding."
  };
}

// ---------- TLS ----------
async function inspectTls(target) {
  const { url, hostname } = parseTarget(target);
  if (url.protocol !== "https:") throw bad("TLS assessment requires an HTTPS target.");
  const port = Number(url.port || 443);
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: hostname, port, servername: net.isIP(hostname) ? undefined : hostname,
      rejectUnauthorized: false, timeout: TIMEOUT_MS
    }, () => {
      const cert = socket.getPeerCertificate();
      const cipher = socket.getCipher ? socket.getCipher() : null;
      const protocol = socket.getProtocol();
      const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
      const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
      const now = new Date();
      const result = {
        host: hostname, port, protocol,
        weakProtocol: WEAK_TLS_PROTOCOLS.has(protocol || ""),
        cipher: cipher ? { name: cipher.name, version: cipher.version } : null,
        authorizedByNode: socket.authorized,
        authorizationError: socket.authorizationError || null,
        certificate: {
          subject: cert.subject || null, issuer: cert.issuer || null,
          validFrom: validFrom ? validFrom.toISOString() : null,
          validTo: validTo ? validTo.toISOString() : null,
          expired: validTo ? validTo < now : null,
          daysUntilExpiry: validTo ? Math.floor((validTo - now) / 86400000) : null
        }
      };
      socket.end();
      resolve(result);
    });
    socket.on("timeout", () => socket.destroy(new Error("TLS connection timed out.")));
    socket.on("error", reject);
  });
}

// ---------- DNS ----------
async function inspectDns(target) {
  const { hostname } = parseTarget(target);
  const [a, aaaa, mx, ns, txt] = await Promise.allSettled([
    dns.resolve4(hostname), dns.resolve6(hostname), dns.resolveMx(hostname),
    dns.resolveNs(hostname), dns.resolveTxt(hostname)
  ]);
  const val = x => x.status === "fulfilled" ? x.value : [];
  const txtJoined = val(txt).map(x => x.join(""));
  return {
    hostname, A: val(a), AAAA: val(aaaa),
    MX: val(mx).map(x => ({ exchange: x.exchange, priority: x.priority })),
    NS: val(ns), TXT: txtJoined,
    hasSpf: txtJoined.some(t => t.toLowerCase().startsWith("v=spf1")),
    hasDmarc: false, // DMARC lives at _dmarc.<domain>; left as a known limitation, see README
    note: "DNS records are informational; absence of a record is not automatically a vulnerability."
  };
}

// ---------- Nmap (optional) ----------
async function runNmap(target) {
  const { hostname } = parseTarget(target, true);
  if (!net.isIP(hostname) && !/^(?=.{1,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(\.([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?))*$/i.test(hostname)) {
    throw bad("Invalid hostname.");
  }
  return new Promise((resolve, reject) => {
    const args = ["-sT", "-T3", "--top-ports", "100", "--open", "-oG", "-", hostname];
    const child = spawn("nmap", args, { shell: false, windowsHide: true });
    let output = "", error = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 45000);
    child.stdout.on("data", d => { output += d.toString(); if (output.length > 200000) child.kill("SIGKILL"); });
    child.stderr.on("data", d => { error += d.toString().slice(0, 4000); });
    child.on("error", () => { clearTimeout(timer); reject(new Error("Nmap unavailable. Install Nmap on the backend host.")); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(error || "Nmap scan failed."));
      const ports = output.split(/\r?\n/).filter(line => line.includes("Ports:"))
        .flatMap(line => {
          const match = line.match(/Ports:\s*(.*)/);
          return match ? match[1].split(",").map(p => {
            const m = p.trim().match(/^(\d+)\/open\/tcp\/\/([^/]*)/);
            return m ? { port: Number(m[1]), service: m[2] || "unknown" } : null;
          }).filter(Boolean) : [];
        });
      resolve({ host: hostname, scanType: "TCP connect; top 100 ports; open ports only", openPorts: ports });
    });
  });
}

// ---------- Risk scoring ----------
function scoreAssessment(results) {
  let score = 0;
  const reasons = [];
  const missingHeaders = (results.headers?.checks || []).filter(c => !c.present).length;
  if (missingHeaders > 0) { score += missingHeaders * 5; reasons.push(`${missingHeaders} recommended header(s) missing`); }
  if (results.tls && !results.tls.error) {
    if (results.tls.weakProtocol) { score += 25; reasons.push(`Weak TLS protocol in use: ${results.tls.protocol}`); }
    if (results.tls.certificate?.expired) { score += 30; reasons.push("TLS certificate is expired"); }
    else if (results.tls.certificate?.daysUntilExpiry != null && results.tls.certificate.daysUntilExpiry < 14) {
      score += 10; reasons.push("TLS certificate expiring within 14 days");
    }
  }
  if (results.cookies) {
    const insecure = (results.cookies.cookies || []).filter(c => c.flaggedInsecure).length;
    if (insecure > 0) { score += insecure * 8; reasons.push(`${insecure} cookie(s) missing Secure/HttpOnly`); }
  }
  if (results.cors) {
    for (const f of results.cors.findings || []) score += f.severity === "high" ? 20 : 10;
    if ((results.cors.findings || []).length) reasons.push("Possible CORS misconfiguration");
  }
  if (results.methods && (results.methods.riskyMethodsExposed || []).length) {
    score += 10; reasons.push(`Risky HTTP method(s) advertised: ${results.methods.riskyMethodsExposed.join(", ")}`);
  }
  let level = "low";
  if (score >= 60) level = "high";
  else if (score >= 25) level = "medium";
  return { score, level, reasons };
}

async function runAssessment(target) {
  const results = {};
  const tasks = await Promise.allSettled([
    inspectHeaders(target),
    inspectTls(target).catch(e => ({ error: e.message })),
    inspectDns(target),
    inspectCookies(target).catch(e => ({ error: e.message })),
    inspectCors(target).catch(e => ({ error: e.message })),
    inspectHttpMethods(target).catch(e => ({ error: e.message }))
  ]);
  const pick = i => tasks[i].status === "fulfilled" ? tasks[i].value : { error: tasks[i].reason?.message };
  results.headers = pick(0);
  results.tls = pick(1);
  results.dns = pick(2);
  results.cookies = pick(3);
  results.cors = pick(4);
  results.methods = pick(5);
  results.risk = scoreAssessment(results);
  results.summary = {
    riskScore: results.risk.score,
    riskLevel: results.risk.level,
    reasons: results.risk.reasons,
    overallNote: "Preliminary defensive review only. Validate findings manually; no exploit attempts were made."
  };
  return results;
}

module.exports = {
  inspectHeaders, inspectTls, inspectDns, inspectCookies, inspectCors,
  inspectHttpMethods, runNmap, runAssessment, scoreAssessment
};
