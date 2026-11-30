"""
ClinicalEvidenceExtractor: pulls structured clinical evidence out of raw
clinical-note text, with source location tracking (page markers like
"--- PAGE 2 ---" are preserved by the document processor, see
document_processor.py) so every extracted fact can later be cited.

Approach: deterministic keyword / regex extraction tuned to the kinds of
statements medical necessity policies actually check for (symptom
duration, conservative treatment, treatment failure, physician
recommendation). This intentionally avoids letting a generative model
"summarize" clinical notes, since summarization is exactly where
hallucinated facts creep in. Every value returned here is either a direct
regex capture from the source text or a source-quoted match.
"""

import re
import logging
from typing import List, Dict, Any

logger = logging.getLogger("claimassist.clinical_extractor")


DURATION_PATTERN = r"(?:for|persisted for|x)\s*(\d+)\s*(week|month|day)s?"
SYMPTOM_KEYWORDS = [
    "lower back pain", "low back pain", "neck pain", "radiculopathy",
    "numbness", "tingling", "weakness", "sciatica",
]
_WORD_NUM = r"(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)"
CONSERVATIVE_TREATMENT_PATTERNS = [
    (rf"({_WORD_NUM}\s*weeks?\s*of\s*physical\s*therapy)", "physical therapy"),
    (rf"(physical\s*therapy.{{0,40}}?{_WORD_NUM}\s*weeks?)", "physical therapy"),
    (rf"({_WORD_NUM}\s*weeks?\s*of\s*physiotherapy)", "physical therapy"),
    (rf"(physiotherapy[^.]{{0,40}}?{_WORD_NUM}\s*weeks?)", "physical therapy"),
    (r"(NSAID[S]?\b[^.]*)", "NSAID medication"),
    (r"(home\s*exercise\s*(?:program|plan)[^.]*)", "home exercise program"),
]
FAILURE_KEYWORDS = [
    "did not provide sufficient improvement", "no significant improvement",
    "no meaningful reduction", "minimal improvement", "failed", "unsuccessful",
    "discontinued due to lack of efficacy",
]
RECOMMENDATION_PATTERN = r"(?:physician\s*)?recommends?\s+([^.\n]+)"
# "Plan: total knee replacement advised." — a planned procedure, not a follow-up visit.
PLAN_PATTERN = r"\b(?:plan|advice)\s*:\s*([^.\n]*?\b(?:advised|planned|scheduled)\b[^.\n]*)"

# Investigation reports on file (imaging, cardiac and laboratory work-up).
INVESTIGATION_PATTERNS = [
    (r"\bMRI\b[^.\n]*", "MRI"),
    (r"\b(?:CT|computed tomography)\s*(?:scan)?\b[^.\n]*", "CT scan"),
    (r"\bx-?ray\b[^.\n]*", "X-ray"),
    (r"\b(?:nerve conduction|NCV|EMG)\b[^.\n]*", "nerve conduction / EMG"),
    (r"\b(?:ECG|EKG|electrocardiogram)\b[^.\n]*", "ECG"),
    (r"\b(?:2D\s*)?echo(?:cardiogra(?:m|phy))?\b[^.\n]*", "echocardiography"),
    (r"\b(?:coronary\s+)?angiogra(?:m|phy)\b[^.\n]*", "angiography"),
    (r"\b(?:ultrasound|USG|sonography)\b[^.\n]*", "ultrasound"),
    (r"\b(?:troponin|HbA1c|CBC|complete blood count|blood sugar|creatinine)\b[^.\n]*", "laboratory tests"),
]
PREAUTH_PATTERN = (r"(?:pre-?auth(?:ori[sz]ation)?|cashless\s+(?:approval|authori[sz]ation))[^.\n]{0,60}?"
                   r"\b(?:reference|ref|no|number|id)\b\.?(?:\s*(?:no|number)\b\.?)?[\s:#-]*"
                   r"([A-Z0-9][A-Z0-9/-]*\d[A-Z0-9/-]*)")
EMERGENCY_PATTERN = r"(?:emergency\s+admission|admitted\s+(?:through|via|in)\s+(?:the\s+)?(?:emergency|casualty)|brought\s+to\s+(?:the\s+)?(?:emergency|casualty))"
# "Insurer intimated by the hospital within 6 hours of admission", "TPA was
# informed within 2 days". Captures the number and the unit.
INTIMATION_PATTERN = (r"(?:insurer|insurance\s+company|TPA)\s+(?:was\s+)?(?:intimated|informed|notified)"
                      r"[^.\n]{0,40}?within\s+(\d+)\s*(hours?|hrs?|days?)")
ROOM_CATEGORY_PATTERN = r"\b(general ward|semi-?private(?:\s+room)?|twin[- ]sharing(?:\s+room)?|single\s+(?:private\s+)?(?:ac\s+)?room|private\s+room|deluxe\s+room|suite|ICU|intensive care unit)\b"
ROOM_RENT_PATTERN = r"room\s+(?:rent|charges?|tariff)[^.\n]{0,30}?(?:Rs\.?|INR|₹)\s*([\d,]+)"
# "a deluxe single room at Rs. 9,000 per day" / "ward at ₹1,500/day"
ROOM_RATE_PATTERN = (r"\b(?:room|ward|suite)\b[^.\n]{0,25}?(?:Rs\.?|INR|₹)\s*([\d,]+)(?:/-)?\s*"
                     r"(?:per\s+day|/\s*day|a\s+day|daily|per\s+night)")
PED_DISCLOSED_PATTERN = r"(?:disclosed|declared)\s+(?:in|at|on)\s+(?:the\s+)?(?:proposal|enrol?ment|policy\s+application)[^.\n]*"
FIRST_DIAGNOSED_PATTERN = r"(?:first|initially|newly)\s+diagnosed\s+(?:in|on|with)?\s*([^.\n]{3,60})"

# Negation cues in the few words before a finding ("no weakness", "has not
# failed", "denies numbness"). Checked only within the same sentence.
NEGATION_CUE = re.compile(r"\b(no|not|denies|denied|without|negative\s+for|free\s+of)\b", re.IGNORECASE)
NEGATION_WINDOW_WORDS = 6


def _is_negated(text: str, start: int) -> bool:
    """True if a negation cue appears within a few words before `start`, in the same sentence."""
    sentence_start = max(text.rfind(".", 0, start), text.rfind("\n", 0, start)) + 1
    preceding = text[sentence_start:start].split()[-NEGATION_WINDOW_WORDS:]
    return bool(NEGATION_CUE.search(" ".join(preceding)))


def _first_affirmed(pattern: str, pages: List[Dict[str, Any]]):
    """Like _find_with_source, but skips matches that are negated."""
    for page in pages:
        page_text = _normalize_whitespace(page["text"])
        for match in re.finditer(pattern, page_text, re.IGNORECASE):
            if not _is_negated(page_text, match.start()):
                return match, page["page"]
    return None, None


def _split_pages(text: str) -> List[Dict[str, Any]]:
    """Split text on '--- PAGE N ---' markers; default everything to page 1 if absent."""
    parts = re.split(r"---\s*PAGE\s*(\d+)\s*---", text, flags=re.IGNORECASE)
    if len(parts) == 1:
        return [{"page": 1, "text": text}]
    pages = []
    # parts alternates [preamble, page_num, page_text, page_num, page_text, ...]
    if parts[0].strip():
        pages.append({"page": 1, "text": parts[0]})
    for i in range(1, len(parts), 2):
        page_num = int(parts[i])
        page_text = parts[i + 1] if i + 1 < len(parts) else ""
        pages.append({"page": page_num, "text": page_text})
    return pages


def _normalize_whitespace(text: str) -> str:
    """Collapse line-wraps within a paragraph to single spaces, so regexes
    like duration/recommendation patterns aren't broken by mid-sentence
    line breaks, while still treating blank lines as paragraph breaks."""
    paragraphs = re.split(r"\n\s*\n", text)
    return "\n\n".join(" ".join(p.split()) for p in paragraphs)


def _find_with_source(pattern: str, pages: List[Dict[str, Any]], flags=re.IGNORECASE):
    for page in pages:
        match = re.search(pattern, _normalize_whitespace(page["text"]), flags)
        if match:
            return match, page["page"]
    return None, None


def extract_clinical_evidence(text: str) -> Dict[str, Any]:
    pages = _split_pages(text)
    evidence: Dict[str, Any] = {
        "symptoms": [],
        "duration": None,
        "severity": None,
        "conservative_treatment": [],
        "previous_medications": [],
        "treatment_failed": False,
        "physician_recommendation": None,
        "sources": {},
    }

    # Symptoms
    for kw in SYMPTOM_KEYWORDS:
        m, _ = _first_affirmed(re.escape(kw), pages)
        if m:
            evidence["symptoms"].append(kw)

    # Severity
    severity_match = re.search(r"\b(mild|moderate|severe)\b", text, re.IGNORECASE)
    if severity_match:
        evidence["severity"] = severity_match.group(1).lower()
        evidence["sources"]["severity"] = _page_of(pages, severity_match.group(0))

    # Duration
    match, page = _find_with_source(DURATION_PATTERN, pages)
    if match:
        evidence["duration"] = f"{match.group(1)} {match.group(2)}s"
        evidence["sources"]["duration"] = page

    # Conservative treatment
    for pattern, label in CONSERVATIVE_TREATMENT_PATTERNS:
        m, page = _find_with_source(pattern, pages)
        if m:
            snippet = m.group(0).strip()
            if label not in evidence["conservative_treatment"]:
                evidence["conservative_treatment"].append(label)
            if "NSAID" in label.upper():
                evidence["previous_medications"].append("NSAIDs")
            evidence["sources"].setdefault("conservative_treatment", []).append(
                {"label": label, "snippet": snippet, "page": page}
            )

    # Treatment failure
    for kw in FAILURE_KEYWORDS:
        m, page = _first_affirmed(re.escape(kw), pages)
        if m:
            evidence["treatment_failed"] = True
            evidence["sources"]["treatment_failed"] = {"snippet": kw, "page": page}
            break

    # Physician recommendation
    m, page = _find_with_source(RECOMMENDATION_PATTERN, pages)
    if not m:
        m, page = _find_with_source(PLAN_PATTERN, pages)
    if m:
        evidence["physician_recommendation"] = m.group(1).strip().rstrip(".")
        evidence["sources"]["physician_recommendation"] = page

    _extract_admin_evidence(text, pages, evidence)

    evidence["llmAssistedFields"] = []
    evidence["rejectedLLMQuotes"] = []
    if _missing_fields(evidence):
        _llm_quote_fallback(text, pages, evidence)

    evidence["extractionCompleteness"] = _score_completeness(evidence)
    return evidence


# ---------------------------------------------------------------------------
# LLM-assisted fallback
# ---------------------------------------------------------------------------
# Real notes phrase things in ways the regexes above miss ("pain since early
# March", "PT x8 sessions without relief"). When fields are missing and a live
# LLM is configured, the model is asked only to *locate* a verbatim quote for
# each missing field. The quote must appear in the note, and the value is
# still derived from that quote by deterministic rules, so the model can
# point at evidence but never author it.

LLM_QUOTE_PROMPT = """Below are a patient's clinical notes. For each field listed, find the single sentence in the
notes that documents it and copy it EXACTLY, character for character. Use null if the notes don't document it.

Fields:
{fields}

NOTES:
{text}

Respond with a JSON object mapping each field name to the quoted sentence (a string) or null. JSON only."""

_FIELD_DESCRIPTIONS = {
    "duration": "how long the patient's symptoms have lasted (must contain a number of days, weeks, or months)",
    "conservative_treatment": "conservative treatment tried before this request (physical therapy, medications, exercise program, etc.)",
    "treatment_failed": "that conservative treatment did not work or gave inadequate relief",
    "physician_recommendation": "the physician's recommendation or order for the requested service",
}

_LOOSE_DURATION = re.compile(rf"\b({_WORD_NUM})\s*(?:\+\s*)?(day|week|month)s?\b", re.IGNORECASE)
_WORD_VALUES = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
                "eight": 8, "nine": 9, "ten": 10, "twelve": 12}
_TREATMENT_KEYWORDS = [
    ("physical therapy", "physical therapy"), ("physiotherapy", "physical therapy"), (" pt ", "physical therapy"),
    ("nsaid", "NSAID medication"), ("ibuprofen", "NSAID medication"), ("naproxen", "NSAID medication"),
    ("home exercise", "home exercise program"), ("chiropractic", "chiropractic care"),
    ("injection", "injection therapy"), ("muscle relaxant", "muscle relaxant medication"),
]


def _missing_fields(evidence: Dict[str, Any]) -> List[str]:
    missing = []
    if not evidence["duration"]:
        missing.append("duration")
    if not evidence["conservative_treatment"]:
        missing.append("conservative_treatment")
    if not evidence["treatment_failed"]:
        missing.append("treatment_failed")
    if not evidence["physician_recommendation"]:
        missing.append("physician_recommendation")
    return missing


def _page_of_quote(pages: List[Dict[str, Any]], quote: str):
    from app.services.grounding import normalize_text
    needle = normalize_text(quote)
    for page in pages:
        if needle in normalize_text(page["text"]):
            return page["page"]
    return None


def _llm_quote_fallback(text: str, pages: List[Dict[str, Any]], evidence: Dict[str, Any]) -> None:
    from app.services.llm_provider import get_llm_provider, MockLLMProvider
    from app.services.grounding import parse_llm_json

    try:
        provider = get_llm_provider()
        if isinstance(provider, MockLLMProvider):
            return
        missing = _missing_fields(evidence)
        raw = provider.complete(
            system_prompt="You locate verbatim quotes in clinical documents. You never paraphrase or invent text.",
            user_prompt=LLM_QUOTE_PROMPT.format(
                fields="\n".join(f"- {f}: {_FIELD_DESCRIPTIONS[f]}" for f in missing),
                text=text[:8000],
            ),
            max_tokens=800,
        )
        quotes = parse_llm_json(raw) or {}
    except Exception as err:  # the deterministic result is still valid on its own
        logger.warning("Clinical LLM fallback skipped: %s", err)
        return

    for field in missing:
        quote = quotes.get(field)
        if not isinstance(quote, str) or not quote.strip():
            continue
        quote = quote.strip()
        page = _page_of_quote(pages, quote)
        if page is None:
            evidence["rejectedLLMQuotes"].append({"field": field, "quote": quote, "reason": "quote not found in notes"})
            continue
        if _apply_quote(field, quote, page, evidence):
            evidence["llmAssistedFields"].append(field)
        else:
            evidence["rejectedLLMQuotes"].append({"field": field, "quote": quote, "reason": "quote does not state this field"})


def _apply_quote(field: str, quote: str, page: int, evidence: Dict[str, Any]) -> bool:
    lowered = f" {quote.lower()} "
    if field == "duration":
        m = _LOOSE_DURATION.search(quote)
        if not m:
            return False
        raw_n = m.group(1).lower()
        n = int(raw_n) if raw_n.isdigit() else _WORD_VALUES.get(raw_n)
        if not n:
            return False
        evidence["duration"] = f"{n} {m.group(2).lower()}s"
        evidence["sources"]["duration"] = page
        return True

    if field == "conservative_treatment":
        labels = []
        for kw, label in _TREATMENT_KEYWORDS:
            if kw in lowered and label not in labels:
                labels.append(label)
        if not labels:
            return False
        evidence["conservative_treatment"].extend(labels)
        if "NSAID medication" in labels:
            evidence["previous_medications"].append("NSAIDs")
        evidence["sources"]["conservative_treatment"] = [
            {"label": label, "snippet": quote, "page": page} for label in labels
        ]
        return True

    if field == "treatment_failed":
        failure_terms = ("fail", "no improvement", "not improve", "without relief", "no relief", "minimal",
                         "persist", "did not help", "ineffective", "unsuccessful", "worsen", "inadequate")
        if not any(t in lowered for t in failure_terms):
            return False
        evidence["treatment_failed"] = True
        evidence["sources"]["treatment_failed"] = {"snippet": quote, "page": page}
        return True

    if field == "physician_recommendation":
        if not re.search(r"recommend|order|refer|request|plan", lowered):
            return False
        evidence["physician_recommendation"] = quote.rstrip(".")
        evidence["sources"]["physician_recommendation"] = page
        return True

    return False


def _extract_admin_evidence(text: str, pages: List[Dict[str, Any]], evidence: Dict[str, Any]) -> None:
    """Investigations, pre-authorisation, room category and pre-existing-disease
    disclosure — the evidence non-clinical rejection reasons turn on. These are
    reported (and matched) but do not change extractionCompleteness, which
    stays a measure of the clinical record."""
    evidence["investigations"] = []
    for pattern, label in INVESTIGATION_PATTERNS:
        m, page = _first_affirmed(pattern, pages)
        if m and label not in evidence["investigations"]:
            evidence["investigations"].append(label)
            evidence["sources"].setdefault("investigations", []).append(
                {"label": label, "snippet": m.group(0).strip()[:160], "page": page})

    evidence["pre_authorisation"] = None
    m, page = _find_with_source(PREAUTH_PATTERN, pages)
    if m:
        evidence["pre_authorisation"] = m.group(1).strip().rstrip(".,")
        evidence["sources"]["pre_authorisation"] = {"snippet": m.group(0).strip()[:160], "page": page}
    evidence["emergency_admission"] = False
    m, page = _first_affirmed(EMERGENCY_PATTERN, pages)
    if m:
        evidence["emergency_admission"] = True
        evidence["sources"]["emergency_admission"] = {"snippet": m.group(0).strip(), "page": page}

    evidence["intimation_hours"] = None
    m, page = _first_affirmed(INTIMATION_PATTERN, pages)
    if m:
        n = int(m.group(1))
        evidence["intimation_hours"] = n * 24 if m.group(2).lower().startswith("day") else n
        evidence["sources"]["intimation_hours"] = {"snippet": m.group(0).strip(), "page": page}

    evidence["room_category"] = None
    evidence["room_rent_per_day"] = None
    m, page = _find_with_source(ROOM_CATEGORY_PATTERN, pages)
    if m:
        evidence["room_category"] = m.group(1).strip().lower().replace("intensive care unit", "icu")
        evidence["sources"]["room_category"] = {"snippet": m.group(0).strip(), "page": page}
    m, page = _find_with_source(ROOM_RENT_PATTERN, pages)
    if not m:
        m, page = _find_with_source(ROOM_RATE_PATTERN, pages)
    if m:
        evidence["room_rent_per_day"] = int(m.group(1).replace(",", ""))
        evidence["sources"]["room_rent_per_day"] = {"snippet": m.group(0).strip(), "page": page}

    evidence["ped_disclosed"] = False
    evidence["first_diagnosed"] = None
    m, page = _first_affirmed(PED_DISCLOSED_PATTERN, pages)
    if m:
        evidence["ped_disclosed"] = True
        evidence["sources"]["ped_disclosed"] = {"snippet": m.group(0).strip()[:160], "page": page}
    m, page = _find_with_source(FIRST_DIAGNOSED_PATTERN, pages)
    if m:
        evidence["first_diagnosed"] = m.group(1).strip().rstrip(".,")
        evidence["sources"]["first_diagnosed"] = {"snippet": m.group(0).strip()[:160], "page": page}


def _page_of(pages: List[Dict[str, Any]], snippet: str):
    for page in pages:
        if snippet in page["text"]:
            return page["page"]
    return None


def _score_completeness(evidence: Dict[str, Any]) -> float:
    fields = [
        bool(evidence["symptoms"]),
        bool(evidence["duration"]),
        bool(evidence["conservative_treatment"]),
        evidence["treatment_failed"],
        bool(evidence["physician_recommendation"]),
    ]
    return round(sum(fields) / len(fields), 2)
