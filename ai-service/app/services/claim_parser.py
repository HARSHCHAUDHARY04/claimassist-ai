"""
ClaimParser: extracts structured claim fields from raw text pulled out of an
uploaded PDF/TXT/CSV/JSON claim rejection / settlement letter from an Indian
health insurer or TPA.

Uses a hybrid extraction strategy: deterministic regex parsing first for accuracy,
and an LLM-assisted NLP extraction pass as fallback when regex confidence is low
or key fields are missing.
"""

import re
import logging
from datetime import date
from typing import Optional

from app.services.grounding import is_grounded, parse_llm_json

logger = logging.getLogger("claimassist.claim_parser")

# Dates in Indian documents are day-first: DD/MM/YYYY or DD-MM-YYYY (ISO also accepted).
_DATE = r"\d{4}-\d{2}-\d{2}|\d{1,2}[/\-.]\d{1,2}[/\-.]\d{2,4}"
_CURRENCY = r"(?:₹|rs\.?|inr|\$)?"

FIELD_PATTERNS = {
    "claimId": r"claim\s*(?:id|no\.?|number)\s*[:\-]?\s*([A-Za-z0-9\-/]+)",
    "payer": r"(?:payer\s*[:\-]?|(?:insurer|insurance\s*company)(?:\s*name)?\s*[:\-])\s*([^\n\r]+)",
    "procedure": r"(?:treatment\s*/\s*)?procedure\s*[:\-]?\s*(?!code)([^\n\r]+)",
    "procedureCode": r"(?:(?:procedure|package)\s*code|package)\s*[:\-]\s*([A-Za-z0-9\- ]+)",
    "diagnosisCode": r"(?:diagnosis|icd(?:-?10)?)\s*code\s*[:\-]?\s*([A-Za-z0-9. ]+)",
    "denialCode": r"(?:denial|rejection|repudiation|reason)\s*code\s*[:\-]?\s*([A-Za-z0-9\-]+)",
    "denialReason": r"(?:(?:denial|rejection|repudiation)\s*reason|reason\s*for\s*(?:denial|rejection|repudiation))\s*[:\-]?\s*([^\n\r]+)",
    "amount": rf"(?:billed|claimed|claim)?\s*amount(?:\s*claimed)?\s*[:\-]?\s*{_CURRENCY}\s*([\d,]+\.?\d*)",
    "dateOfService": rf"(?:date\s*of\s*(?:service|admission)|admission\s*date)\s*[:\-]?\s*({_DATE})",
    "provider": r"(?:provider\s*[:\-]?|hospital(?:\s*name)?\s*[:\-])\s*([^\n\r]+)",
    "patientName": r"(?:patient\s*name|name\s*of\s*(?:the\s*)?patient|insured\s*name)\s*[:\-]?\s*([^\n\r]+)",
    "patientId": r"(?:patient\s*id|member\s*id|member\s*/\s*patient\s*id|uhid)\s*[:\-]?\s*([A-Za-z0-9\-]+)",
}

# Quoted remarks end at the closing quote; PDF text has no blank lines, so
# unquoted remarks otherwise run to the next blank line or the end of the text.
EOB_EXPLANATION_PATTERN = (
    r'(?:eob\s*explanation|insurer.?s\s*remarks|remarks)\s*[:\-]?\s*'
    r'(?:"([^"]+)"|(.+?)(?:\n\n|\Z))'
)

# Date the insurer issued the rejection; the grievance timeline counts from here.
# Kept out of FIELD_PATTERNS so it doesn't affect extraction confidence.
DENIAL_DATE_PATTERN = (
    r"(?:determination|denial|rejection|repudiation|decision|letter)\s*date\s*[:\-]?\s*"
    rf"({_DATE})"
)

_DATE_FIELDS = ("dateOfService", "denialDate")

# An unlabelled line that is just an insurer's name, e.g. "Kaveri Health Insurance Co. Ltd."
INSURER_LINE_PATTERN = r"^\s*([A-Z][A-Za-z&.'\- ]{2,60}?\b(?:Insurance|Assurance)\b[A-Za-z&.,'\- ]{0,30}?)\s*$"


def normalize_date(value):
    """Return ISO YYYY-MM-DD for ISO or day-first (DD/MM/YYYY, DD-MM-YY) dates; otherwise unchanged."""
    if not isinstance(value, str):
        return value
    v = value.strip()
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}", v):
        return v
    m = re.fullmatch(r"(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{2}|\d{4})", v)
    if not m:
        return value
    day, month, year = int(m.group(1)), int(m.group(2)), m.group(3)
    year = int(year) + 2000 if len(year) == 2 else int(year)
    try:
        return date(year, month, day).isoformat()
    except ValueError:  # e.g. 31/02/2026, or a month-first US date like 08/25/2026
        return value


def parse_amount(value):
    """'₹2,45,000.00', 'Rs. 1,250' and 'INR 900' -> float; None if not a number."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    cleaned = re.sub(r"(?i)₹|rs\.?|inr|\$|,|\s", "", str(value))
    try:
        return float(cleaned)
    except ValueError:
        return None


def _clean(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    return value.strip().strip('"').strip()


_CONFIDENCE_EXCLUDED = ("eobExplanation", "denialDate", "extractionConfidence", "extractionWarnings",
                        "extractedByNLP", "fieldSources", "rejectedLLMFields")

LLM_EXTRACTION_PROMPT = """Extract structured fields from this Indian health insurance claim rejection letter.

DOCUMENT:
{text}

Return a JSON object with exactly these keys, using null for anything not stated in the document:
claimId, patientId, patientName, payer (the insurer), procedure, procedureCode, diagnosisCode,
denialCode (rejection code), denialReason, eobExplanation (insurer's remarks), amount (number, claimed
amount in rupees), dateOfService (date of admission), provider (hospital).

Copy values exactly as they appear in the document. Never guess or infer a value that is not written there.
Respond with JSON only."""


def _recompute_confidence(result: dict) -> None:
    result["extractionWarnings"] = [
        field for field, value in result.items()
        if value is None and field not in _CONFIDENCE_EXCLUDED
    ]
    result["extractionConfidence"] = round(
        1 - (len(result["extractionWarnings"]) / max(len(FIELD_PATTERNS), 1)), 2
    )


def _heuristic_fields(text: str) -> dict:
    """Pattern-based guesses for unlabeled prose, used when no live LLM is configured."""
    from app.data.denial_codes import DENIAL_CODES

    data = {}
    claim_id_m = re.search(r"\b(CLM-[A-Za-z0-9\-]+)\b", text, re.IGNORECASE)
    amount_m = re.search(r"(?:₹|\brs\.?|\binr)\s*([\d,]+\.?\d*)", text, re.IGNORECASE)
    if claim_id_m:
        data["claimId"] = claim_id_m.group(1)
    if amount_m and parse_amount(amount_m.group(1)) is not None:
        data["amount"] = parse_amount(amount_m.group(1))
    for code in DENIAL_CODES:
        if re.search(rf"(?<![A-Z-]){re.escape(code)}(?![A-Z-])", text, re.IGNORECASE):
            data["denialCode"] = code
            break
    return data


def _llm_nlp_fallback(text: str, current_result: dict) -> dict:
    """Fill fields the regex pass missed.

    With a live LLM, its JSON answer is only merged field-by-field when the
    value is grounded in the source text (see grounding.is_grounded);
    ungrounded values are listed in `rejectedLLMFields` for the reviewer.
    Without one (mock mode), falls back to pattern heuristics.
    """
    try:
        from app.services.llm_provider import get_llm_provider, MockLLMProvider
        provider = get_llm_provider()
        sources = current_result.setdefault("fieldSources", {})
        rejected = current_result.setdefault("rejectedLLMFields", [])

        # A live LLM is asked first; the pattern heuristics then fill whatever
        # is still missing, so an unhelpful or ungrounded LLM answer can never
        # leave the result worse than having no LLM at all.
        passes = []
        if not isinstance(provider, MockLLMProvider):
            try:
                raw = provider.complete(
                    system_prompt="You extract structured data from healthcare claim documents. "
                                  "You only report values that are written in the document.",
                    user_prompt=LLM_EXTRACTION_PROMPT.format(text=text[:6000]),
                    max_tokens=800,
                )
                passes.append((parse_llm_json(raw) or {}, "llm"))
            except Exception as err:
                logger.warning("LLM claim extraction failed, using heuristics only: %s", err)
        passes.append((_heuristic_fields(text), "heuristic"))

        for candidates, source_label in passes:
            for field, value in candidates.items():
                if field not in current_result or current_result[field] is not None or value in (None, ""):
                    continue
                if field == "amount":
                    if parse_amount(value) is None:
                        rejected.append({"field": field, "value": value, "reason": "not a number"})
                        continue
                    value = parse_amount(value)
                if source_label == "llm" and not is_grounded(value, text):
                    rejected.append({"field": field, "value": value, "reason": "not found in document text"})
                    continue
                current_result[field] = normalize_date(value) if field in _DATE_FIELDS else value
                sources[field] = source_label

        _recompute_confidence(current_result)
        current_result["extractedByNLP"] = any(v != "regex" for v in sources.values())
    except Exception as err:
        logger.warning("LLM NLP extraction fallback skipped: %s", err)

    return current_result


def _extract_denial_date(text: str):
    match = re.search(DENIAL_DATE_PATTERN, text, re.IGNORECASE)
    return normalize_date(_clean(match.group(1))) if match else None


def parse_claim_text(text: str) -> dict:
    """Parse a raw rejection-letter / claim text blob into structured fields using regex + LLM NLP fallback."""
    result = {}
    for field, pattern in FIELD_PATTERNS.items():
        match = re.search(pattern, text, re.IGNORECASE)
        result[field] = _clean(match.group(1)) if match else None

    if result.get("amount"):
        result["amount"] = parse_amount(result["amount"])
    result["dateOfService"] = normalize_date(result.get("dateOfService"))

    # Letterheads often name the insurer on a line of its own, without a label.
    if not result.get("payer"):
        head = re.search(INSURER_LINE_PATTERN, text, re.MULTILINE)
        if head:
            result["payer"] = _clean(head.group(1))

    eob_match = re.search(EOB_EXPLANATION_PATTERN, text, re.IGNORECASE | re.DOTALL)
    result["eobExplanation"] = _clean(eob_match.group(1) or eob_match.group(2)) if eob_match else None
    result["denialDate"] = _extract_denial_date(text)

    result["fieldSources"] = {f: "regex" for f in FIELD_PATTERNS if result.get(f) is not None}
    result["rejectedLLMFields"] = []
    _recompute_confidence(result)
    result["extractedByNLP"] = False

    # Trigger LLM NLP pass if confidence is low (< 0.75) or key fields are missing
    missing_keys = [k for k in ("claimId", "denialCode", "procedure", "payer") if result.get(k) is None]
    if result["extractionConfidence"] < 0.75 or missing_keys:
        logger.info("Regex extraction confidence %.2f low (missing: %s), triggering NLP pass...", result["extractionConfidence"], missing_keys)
        result = _llm_nlp_fallback(text, result)

    result["warnings"] = _ocr_warnings(text, result)
    result["needsReview"] = bool(result["warnings"]) or result.get("claimId") is None
    return result


_AMOUNT_LINE = re.compile(r"(?:claimed|billed|claim)?\s*amount[^\n:]*[:\-]\s*([^\n]{0,30})", re.IGNORECASE)
_CURRENCY_MARK = re.compile(r"₹|\brs\.?|\binr\b", re.IGNORECASE)


def _ocr_warnings(text, result: dict) -> list:
    """Fields a person should check when the letter was read by OCR.

    Tesseract's English model has no ₹ glyph: "₹1,20,000" comes out as
    "21,20,000" or "%1,20,000", and the letter O in ICD-10 codes as zero.
    Neither can be corrected safely by rule, so they are flagged instead."""
    from app.services.document_processor import used_ocr
    if not used_ocr(text):
        return []
    warnings = []
    if result.get("amount") is not None:
        m = _AMOUNT_LINE.search(text)
        if m and not _CURRENCY_MARK.search(m.group(1)):
            warnings.append({
                "field": "amount",
                "message": ("The amount was read from a scanned image without a ₹ sign. OCR often reads ₹ as a digit "
                            "(₹1,20,000 can become 21,20,000), so please check it against the letter."),
            })
    code = result.get("diagnosisCode")
    if code and re.match(r"^\d", str(code)):
        warnings.append({
            "field": "diagnosisCode",
            "message": "ICD-10 codes start with a letter. OCR may have read the letter O as zero; please check it.",
        })
    warnings.append({"field": None, "message": "This letter was read by OCR. Check every field against the original."})
    return warnings


def parse_claim_json(payload: dict) -> dict:
    """Normalize an already-structured JSON claim upload."""
    result = {field: payload.get(field) for field in FIELD_PATTERNS.keys()}
    result["eobExplanation"] = payload.get("eobExplanation")
    result["extractionWarnings"] = [f for f, v in result.items() if v is None]
    result["denialDate"] = normalize_date(payload.get("denialDate"))
    result["dateOfService"] = normalize_date(result.get("dateOfService"))
    result["amount"] = parse_amount(result.get("amount"))
    result["extractionConfidence"] = 1.0 if not result["extractionWarnings"] else 0.85
    result["extractedByNLP"] = False
    return result


def _blank_to_none(value):
    """pandas yields NaN for empty CSV cells; treat those (and blank strings) as missing."""
    if value is None:
        return None
    if isinstance(value, float) and value != value:
        return None
    if isinstance(value, str):
        value = value.strip()
        return value or None
    return value


def parse_claim_csv_row(row: dict) -> dict:
    """Normalize a CSV row into claim fields."""
    normalized = {
        str(k).strip().lower().replace(" ", "").replace("_", ""): _blank_to_none(v)
        for k, v in row.items()
    }
    mapping = {
        "claimId": ("claimid", "claimno", "claimnumber"),
        "payer": ("payer", "insurer", "insurancecompany"),
        "procedure": "procedure",
        "procedureCode": "procedurecode",
        "diagnosisCode": "diagnosiscode",
        "denialCode": ("denialcode", "rejectioncode"),
        "denialReason": ("denialreason", "rejectionreason"),
        "amount": ("amount", "claimedamount"),
        "dateOfService": ("dateofservice", "dateofadmission", "admissiondate"),
        "provider": ("provider", "hospital"),
        "patientName": "patientname",
        "patientId": ("patientid", "uhid"),
    }

    def first(keys):
        for key in (keys if isinstance(keys, tuple) else (keys,)):
            if normalized.get(key) is not None:
                return normalized[key]
        return None

    result = {field: first(keys) for field, keys in mapping.items()}
    result["amount"] = parse_amount(result.get("amount"))
    result["dateOfService"] = normalize_date(result.get("dateOfService"))
    result["eobExplanation"] = first(("eobexplanation", "remarks"))
    result["denialDate"] = normalize_date(first(("denialdate", "rejectiondate")))
    result["extractionWarnings"] = [f for f in mapping if result.get(f) is None]
    result["extractionConfidence"] = round(1 - (len(result["extractionWarnings"]) / len(mapping)), 2)
    result["extractedByNLP"] = False
    return result
