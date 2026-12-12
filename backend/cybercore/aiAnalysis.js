"use strict";
/**
 * Aureon CyberCore v3 — AI-assisted finding analysis.
 * Does NOT call any AI provider itself. Pass a callLLM(prompt) => Promise<string>
 * wired to Aureon's existing backend AI call (Gemini/Groq — see server.js).
 * Without one, falls back to local heuristic scoring so this still works standalone.
 */

const PROMPT_TEMPLATE = (findingsJson) => `You are a defensive security analyst. Given this JSON of
automated scan findings for an AUTHORIZED assessment, respond with ONLY a JSON object
(no markdown fences, no prose) with this shape:

{
  "summary": "2-3 sentence plain-language summary of the overall posture",
  "riskScore": <0-100 integer>,
  "riskLevel": "low" | "medium" | "high",
  "findings": [
    {
      "title": "short finding name",
      "likelyFalsePositive": true/false,
      "explanation": "plain-language explanation of what this means and why it matters",
      "remediation": "concrete, specific fix suggestion"
    }
  ]
}

Findings JSON:
${JSON.stringify(findingsJson).slice(0, 12000)}
`;

function localHeuristicAnalysis(findings) {
  let score = 0;
  const items = [];

  const missing = (findings.headers?.checks || []).filter(c => !c.present).length;
  if (missing) {
    score += missing * 5;
    items.push({
      title: "Missing recommended HTTP security headers",
      likelyFalsePositive: false,
      explanation: `${missing} recommended header(s) not set.`,
      remediation: "Add the missing headers at your web server/reverse-proxy or app middleware level."
    });
  }

  if (findings.vulnScan?.reflectedXss?.reflected) {
    score += 20;
    items.push({
      title: "Possible reflected input (XSS surface)",
      likelyFalsePositive: false,
      explanation: "A test marker was reflected unescaped in the response body.",
      remediation: "Context-aware output encoding on user-controlled values; add a CSP."
    });
  }
  if (findings.vulnScan?.sqlErrorSignature?.possibleInjectionPoint) {
    score += 30;
    items.push({
      title: "Possible SQL error-based injection point",
      likelyFalsePositive: false,
      explanation: "A database error signature appeared after a single-quote probe.",
      remediation: "Use parameterized queries/prepared statements; never concatenate input into SQL."
    });
  }
  const bannerFindings = findings.vulnScan?.serverBanner?.findings || [];
  if (bannerFindings.length) {
    score += 10;
    items.push({
      title: "Potentially outdated server software",
      likelyFalsePositive: true,
      explanation: bannerFindings.join("; "),
      remediation: "Confirm the exact version and check it against the CVE database (nvd.nist.gov)."
    });
  }

  let level = "low";
  if (score >= 50) level = "high";
  else if (score >= 20) level = "medium";

  return {
    summary: `Local heuristic analysis (no AI wired): ${items.length} notable item(s), score ${score}.`,
    riskScore: Math.min(score, 100),
    riskLevel: level,
    findings: items,
    note: "Pass callLLM wired to your Aureon Gemini/Groq backend for richer AI-written explanations."
  };
}

async function analyzeWithAI(findings, callLLM) {
  if (typeof callLLM !== "function") return localHeuristicAnalysis(findings);
  const prompt = PROMPT_TEMPLATE(findings);
  const raw = await callLLM(prompt);
  try {
    let cleaned = raw.trim().replace(/^```json/i, "").replace(/```$/, "").trim();
    return JSON.parse(cleaned);
  } catch {
    return { summary: raw, riskScore: null, riskLevel: "unknown", findings: [], note: "AI response was not valid JSON; showing raw text." };
  }
}

module.exports = { analyzeWithAI, localHeuristicAnalysis };
