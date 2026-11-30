"""
RequirementExtractor: turns retrieved policy chunks into discrete,
structured requirement objects (spec section 12).

Rule-based on purpose: requirement language in medical-necessity policies
is reliably signaled by modal/obligation phrasing ("must", "required",
"at least", "prior to"). Extracting requirements this way keeps every
requirement traceable to an exact sentence in an exact policy chunk —
nothing is paraphrased or invented.
"""

import re
from typing import List, Dict, Any

REQUIREMENT_SIGNAL_PATTERN = re.compile(
    # A "." inside "Rs. 5,000", "No. 12" or "2.5" does not end a sentence.
    r"((?:[^.]|(?<=Rs)\.|(?<=No)\.|\.(?=\d))*\b(?:must|required|at least|prior to|shall|need to|payable up to|only if|limited to|not exceed)\b"
    r"(?:[^.]|(?<=Rs)\.|(?<=No)\.|\.(?=\d))*\.)",
    re.IGNORECASE,
)

# Sentences describing the guideline itself ("This guideline defines the
# criteria that must be documented...") use obligation words but are not
# requirements a claim can satisfy.
DOCUMENT_META_PATTERN = re.compile(r"^this\s+(?:guideline|policy|document)\b", re.IGNORECASE)

# Human-readable short labels inferred from keywords in the requirement text,
# used to align requirements with clinical evidence fields during matching.
LABEL_RULES = [
    (r"persist(ed)?\s+for\s+at\s+least|duration\s+of\s+symptoms", "symptom_duration"),
    (r"fail(ed|ure)\s+to\s+produce|meaningful\s+improvement|intolerant", "treatment_failure"),
    (r"conservative\s+(?:\([^)]*\)\s+)?treatment|physical\s+therapy|physiotherapy|pharmacologic|\bNSAIDs?\b", "conservative_treatment"),
    # A bare "six (6) weeks" with no treatment named is a symptom-duration rule;
    # "six weeks of physiotherapy" is caught by the rule above first.
    (r"six\s*\(?6\)?\s*weeks", "symptom_duration"),
    (r"physician.{0,20}document|clinical\s+rationale|advanced\s+imaging", "physician_documentation"),
    # Non-clinical conditions behind PREAUTH / ROOM-RENT / PED rejections.
    (r"pre-?authori[sz]ation|cashless\s+(?:approval|request|authori[sz]ation)|prior\s+approval|intimat(?:e|ed|ion)\s+(?:the\s+insurer\s+)?within", "pre_authorisation"),
    (r"room\s+(?:rent|category|charges?|tariff)|single\s+private\s+room|per\s+day\s+of\s+(?:the\s+)?sum\s+insured", "room_category"),
    (r"pre-?existing|disclos|proposal\s+form", "ped_disclosure"),
    (r"investigation|diagnostic\s+(?:test|report)|imaging|\bMRI\b|\bCT\b|x-?ray|\bECG\b|angiogra|echocardiogra|ultrasound|\bUSG\b|sonograph|laboratory|lab\s+report", "investigation"),
]


def _infer_label(sentence: str) -> str:
    for pattern, label in LABEL_RULES:
        if re.search(pattern, sentence, re.IGNORECASE):
            return label
    return "general"


def extract_requirements(policy_chunks: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    policy_chunks: results from rag_engine.retrieve_policy_sections
    Returns a de-duplicated, numbered list of requirement objects.
    """
    requirements = []
    seen_text = set()
    counter = 1

    for chunk in policy_chunks:
        for match in REQUIREMENT_SIGNAL_PATTERN.finditer(chunk["text"]):
            sentence = match.group(1).strip()
            normalized = re.sub(r"\s+", " ", sentence).lower()
            if normalized in seen_text or len(sentence) < 15 or DOCUMENT_META_PATTERN.match(sentence):
                continue
            seen_text.add(normalized)
            requirements.append({
                "requirementId": f"REQ-{counter}",
                "label": _infer_label(sentence),
                "text": sentence,
                "section": chunk["section"],
                "page": chunk["page"],
                "policyName": chunk["policyName"],
            })
            counter += 1

    return requirements
