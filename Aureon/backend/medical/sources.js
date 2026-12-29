"use strict";
/**
 * Trusted source registry (from the Medical Intelligence Blueprint, section 12).
 * Phase 1 does NOT ingest these into a vector DB / RAG pipeline — that's a much
 * larger separate build (OCR, chunking, licensing checks, versioning — see
 * blueprint section 10 and roadmap phase 2+). For now this list is used to:
 *   1. Instruct the AI to point users to these specific sources by name when
 *      a question would benefit from an official guideline, instead of
 *      inventing a citation.
 *   2. Show as a "sources we trust" reference list in the UI.
 */
const TRUSTED_SOURCES = [
  { name: "MoHFW Standard Treatment Guidelines", url: "https://clinicalestablishments.mohfw.gov.in/en/standard-treatment-guidelines", scope: "India — specialty-wise treatment guidelines" },
  { name: "ICMR Guidelines", url: "https://www.icmr.gov.in/guidelines", scope: "India — research & disease-specific guidelines" },
  { name: "WHO Guidelines", url: "https://www.who.int/publications/who-guidelines", scope: "International public-health & clinical guidance" },
  { name: "NICE Guidance", url: "https://www.nice.org.uk/guidance", scope: "UK — evidence-based clinical guidelines" },
  { name: "PubMed", url: "https://pubmed.ncbi.nlm.nih.gov/", scope: "Biomedical literature search (not automatically a protocol)" },
  { name: "NCBI Bookshelf", url: "https://www.ncbi.nlm.nih.gov/books/", scope: "Medical textbooks & reviews — verify dates" },
  { name: "CDC", url: "https://www.cdc.gov/", scope: "US-context infectious disease & public health guidance" },
  { name: "CDSCO Guidance", url: "https://cdsco.mohfw.gov.in/opencms/opencms/en/Acts-and-rules/Guidance-documents/", scope: "India — drug/device regulatory guidance" },
  { name: "Indian Pharmacopoeia Commission / PvPI", url: "https://www.ipc.gov.in/", scope: "India — pharmacovigilance & adverse drug reactions" }
];

function sourcesHint() {
  return TRUSTED_SOURCES.map(s => `- ${s.name} (${s.scope}): ${s.url}`).join("\n");
}

module.exports = { TRUSTED_SOURCES, sourcesHint };
