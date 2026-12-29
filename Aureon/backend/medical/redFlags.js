"use strict";
/**
 * Aureon Medical — Red-flag emergency detector.
 * This runs BEFORE any AI call. If a message matches a red-flag pattern,
 * the emergency response is returned immediately — no AI reasoning step,
 * no delay, no "let me ask a few questions first".
 *
 * Patterns are intentionally broad (prefer false positives over missed
 * emergencies) and bilingual (English + common Hindi/Hinglish phrasing).
 */

const RED_FLAG_PATTERNS = [
  // Cardiac
  { re: /chest pain|chest.*(tight|pressure|heavy)|seene? mein dard|chhati mein dard/i, category: "possible cardiac emergency" },
  // Stroke (FAST)
  { re: /face.*droop|slurred speech|sudden weakness.*(arm|leg|face|side)|can'?t speak properly|achanak.*(bolne mein|chehra|haath).*kamzori|latpat.*bol/i, category: "possible stroke" },
  // Breathing
  { re: /can'?t breathe|severe (breathing|shortness of breath)|gasping for air|saans nahi aa rahi|saans phool rahi/i, category: "severe breathing difficulty" },
  // Anaphylaxis / severe allergic reaction
  { re: /throat (swelling|closing)|face.*swelling.*(allerg|reaction)|anaphyla|allergic reaction.*(breath|swell|faint)/i, category: "possible anaphylaxis" },
  // Bleeding
  { re: /heavy bleeding|won'?t stop bleeding|bleeding a lot|bahut khoon beh raha|khoon rukta nahi/i, category: "major bleeding" },
  // Seizure
  { re: /seizure|convulsion|fits? (started|continuing)|daura pad raha|mirgi ka daura/i, category: "seizure" },
  // Altered consciousness
  { re: /unconscious|not responding|unresponsive|behosh|hosh nahi/i, category: "altered consciousness" },
  // Poisoning / overdose
  { re: /overdose|swallowed (poison|pills|medicine).*accident|poisoning|zeher kha liya|galti se dawai kha li/i, category: "possible poisoning/overdose" },
  // Severe dehydration
  { re: /severe dehydration|not urinating.*(hours|day)|extreme (thirst|weakness).*(vomit|diarrhea)/i, category: "severe dehydration" },
  // Sepsis signs
  { re: /high fever.*(confusion|rapid breathing|rapid heart)|sepsis/i, category: "possible sepsis" },
  // Major trauma
  { re: /car accident|fell from height|major trauma|severe injury.*(head|spine|chest)|bada accident/i, category: "major trauma" },
  // Obstetric emergency
  { re: /pregnan.*(heavy bleeding|severe pain|not moving|no movement)|labor.*(bleeding|severe pain)/i, category: "possible obstetric emergency" },
  // Suicidal crisis — handled with extra care, see routes.js
  { re: /suicid|want to die|end my life|khud ko khatam|marna chahta|marna chahti|jeena nahi chahta/i, category: "crisis — possible suicidal ideation" }
];

const INDIA_EMERGENCY_NUMBERS = {
  ambulance: "108 / 102",
  national: "112",
  note: "Numbers shown are for India. If Aureon detects a different country context, these should be swapped — do not hardcode for all regions."
};

const CRISIS_RESOURCES_INDIA = [
  { name: "iCall (TISS)", contact: "9152987821" },
  { name: "Vandrevala Foundation", contact: "1860-2662-345 / 1800-2333-330" },
  { name: "AASRA", contact: "9820466726" }
];

function detectRedFlags(message) {
  if (!message || typeof message !== "string") return { flagged: false, matches: [] };
  const matches = RED_FLAG_PATTERNS
    .filter(p => p.re.test(message))
    .map(p => p.category);
  return { flagged: matches.length > 0, matches };
}

function isCrisisMatch(matches) {
  return matches.some(m => m.startsWith("crisis"));
}

function buildEmergencyResponse(matches) {
  const isCrisis = isCrisisMatch(matches);
  const lines = [];
  lines.push("⚠️ **Yeh ek emergency jaisa lag raha hai. Please turant madad lein.**");
  lines.push("");
  if (isCrisis) {
    lines.push("Aap akele nahi hain, aur abhi madad available hai:");
    for (const r of CRISIS_RESOURCES_INDIA) lines.push(`- ${r.name}: ${r.contact}`);
    lines.push("");
    lines.push("Agar aap turant khatre mein hain, please nearest emergency room jaayein ya kisi trusted person ko turant batayein.");
  } else {
    lines.push(`Detected: ${matches.join(", ")}.`);
    lines.push("");
    lines.push(`Turant emergency services ko call karein (India: ${INDIA_EMERGENCY_NUMBERS.national} ya ambulance ${INDIA_EMERGENCY_NUMBERS.ambulance}) ya nearest emergency room jaayein.`);
    lines.push("Yeh AI assistant diagnosis ya treatment decide nahi kar sakta — is situation mein sabse zaroori hai turant qualified medical help.");
  }
  return {
    emergency: true,
    isCrisis,
    matches,
    message: lines.join("\n")
  };
}

module.exports = { detectRedFlags, buildEmergencyResponse, isCrisisMatch, INDIA_EMERGENCY_NUMBERS, CRISIS_RESOURCES_INDIA };
