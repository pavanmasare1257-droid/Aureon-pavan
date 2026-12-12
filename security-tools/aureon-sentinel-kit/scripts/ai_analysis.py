#!/usr/bin/env python3
"""Aureon Sentinel v4 - AI-assisted finding analysis.

Does NOT call any AI provider itself (no hardcoded API key / endpoint).
Pass in a `call_llm(prompt: str) -> str` function wired to whichever
provider your Aureon backend already uses (Gemini/Groq/etc. — see
Aureon's own server.js callGeminiWithModel/callGroq for a ready function
to reuse). Without one, falls back to simple local heuristics so this
still works standalone.
"""
import json

PROMPT_TEMPLATE = """You are a defensive security analyst. Given this JSON of
automated scan findings for an AUTHORIZED assessment, respond with ONLY a JSON
object (no markdown fences, no prose) with this shape:

{{
  "summary": "2-3 sentence plain-language summary of the overall posture",
  "riskScore": <0-100 integer>,
  "riskLevel": "low" | "medium" | "high",
  "findings": [
    {{
      "title": "short finding name",
      "likelyFalsePositive": true/false,
      "explanation": "plain-language explanation of what this means and why it matters",
      "remediation": "concrete, specific fix suggestion"
    }}
  ]
}}

Findings JSON:
{findings_json}
"""


def build_prompt(findings: dict) -> str:
    return PROMPT_TEMPLATE.format(findings_json=json.dumps(findings, indent=2)[:12000])


def analyze_with_ai(findings: dict, call_llm=None) -> dict:
    """call_llm: callable(prompt) -> str (raw model text). If None, uses local heuristics."""
    if call_llm is None:
        return _local_heuristic_analysis(findings)
    prompt = build_prompt(findings)
    raw = call_llm(prompt)
    try:
        cleaned = raw.strip().strip("`")
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:]
        return json.loads(cleaned)
    except Exception:
        # Model didn't return clean JSON — surface raw text rather than crash
        return {"summary": raw, "riskScore": None, "riskLevel": "unknown", "findings": [],
                "note": "AI response was not valid JSON; showing raw text."}


def _local_heuristic_analysis(findings: dict) -> dict:
    """No-AI fallback: simple rule-based scoring so the feature works without an API key."""
    score = 0
    items = []

    headers = findings.get("headers", {}) or findings.get("web", {})
    missing = []
    if isinstance(headers, dict):
        missing = headers.get("missing") or []
    if missing:
        score += len(missing) * 5
        items.append({
            "title": "Missing recommended HTTP security headers",
            "likelyFalsePositive": False,
            "explanation": f"{len(missing)} recommended header(s) not set: {', '.join(missing)}.",
            "remediation": "Add the missing headers at your web server/reverse-proxy or app middleware level."
        })

    vuln = findings.get("vuln_scan") or findings.get("passiveScan")
    if vuln:
        if vuln.get("reflectedXss", {}).get("reflected"):
            score += 20
            items.append({
                "title": "Possible reflected input (XSS surface)",
                "likelyFalsePositive": False,
                "explanation": "A test marker was reflected unescaped in the response body.",
                "remediation": "Context-aware output encoding on user-controlled values; add a CSP."
            })
        if vuln.get("sqlErrorSignature", {}).get("possibleInjectionPoint"):
            score += 30
            items.append({
                "title": "Possible SQL error-based injection point",
                "likelyFalsePositive": False,
                "explanation": "A database error signature appeared after a single-quote probe.",
                "remediation": "Use parameterized queries/prepared statements; never concatenate input into SQL."
            })
        banner_findings = vuln.get("serverBanner", {}).get("findings") or []
        if banner_findings:
            score += 10
            items.append({
                "title": "Potentially outdated server software",
                "likelyFalsePositive": True,
                "explanation": "; ".join(banner_findings),
                "remediation": "Confirm the exact version and check it against the CVE database (nvd.nist.gov)."
            })

    level = "low"
    if score >= 50:
        level = "high"
    elif score >= 20:
        level = "medium"

    return {
        "summary": f"Local heuristic analysis (no AI wired): {len(items)} notable item(s), score {score}.",
        "riskScore": min(score, 100),
        "riskLevel": level,
        "findings": items,
        "note": "Pass a call_llm function (wired to your Aureon Gemini/Groq backend) for richer AI-written explanations."
    }


if __name__ == "__main__":
    import sys
    if len(sys.argv) < 2:
        print("Usage: python3 ai_analysis.py <path-to-report.json>")
        sys.exit(1)
    with open(sys.argv[1]) as f:
        data = json.load(f)
    print(json.dumps(analyze_with_ai(data), indent=2))
