"""
ClaimParser: extracts structured claim fields from raw text pulled out of an
uploaded PDF/TXT/CSV/JSON EOB or denial letter.

Uses a hybrid extraction strategy: deterministic regex parsing first for accuracy,
and an LLM-assisted NLP extraction pass as fallback when regex confidence is low
or key fields are missing.
"""

import re
import logging
from typing import Optional

from app.services.grounding import is_grounded, parse_llm_json

logger = logging.getLogger("claimassist.claim_parser")

FIELD_PATTERNS = {
    "claimId": r"claim\s*id\s*[:\-]?\s*([A-Za-z0-9\-]+)",
    "payer": r"payer\s*[:\-]?\s*([^\n\r]+)",
    "procedure": r"procedure\s*[:\-]?\s*(?!code)([^\n\r]+)",
    "procedureCode": r"procedure\s*code\s*[:\-]?\s*([A-Za-z0-9 ]+)",
    "diagnosisCode": r"diagnosis\s*code\s*[:\-]?\s*([A-Za-z0-9. ]+)",
    "denialCode": r"denial\s*code\s*[:\-]?\s*([A-Za-z0-9\-]+)",
    "denialReason": r"denial\s*reason\s*[:\-]?\s*([^\n\r]+)",
    "amount": r"(?:billed\s*amount|amount)\s*[:\-]?\s*\$?\s*([\d,]+\.?\d*)",
    "dateOfService": r"date\s*of\s*service\s*[:\-]?\s*([\d]{4}-[\d]{2}-[\d]{2}|[\d]{1,2}/[\d]{1,2}/[\d]{2,4})",
    "provider": r"provider\s*[:\-]?\s*([^\n\r]+)",
    "patientName": r"patient\s*name\s*[:\-]?\s*([^\n\r]+)",
    "patientId": r"patient\s*id\s*[:\-]?\s*([A-Za-z0-9\-]+)",
}

EOB_EXPLANATION_PATTERN = r'eob\s*explanation\s*[:\-]?\s*"?(.+?)"?(?:\n\n|\Z)'

# Date the payer issued the denial; the appeal filing window counts from here.
# Kept out of FIELD_PATTERNS so it doesn't affect extraction confidence.
DENIAL_DATE_PATTERN = (
    r"(?:determination|denial|decision|adjudication)\s*date\s*[:\-]?\s*"
    r"([\d]{4}-[\d]{2}-[\d]{2}|[\d]{1,2}/[\d]{1,2}/[\d]{2,4})"
)


def _clean(value: Optional[str]) -> Optional[str]:
    if value is None:
        return None
    return value.strip().strip('"').strip()


_CONFIDENCE_EXCLUDED = ("eobExplanation", "denialDate", "extractionConfidence", "extractionWarnings",
                        "extractedByNLP", "fieldSources", "rejectedLLMFields")

LLM_EXTRACTION_PROMPT = """Extract structured fields from this denied-claim / EOB document.

DOCUMENT:
{text}

Return a JSON object with exactly these keys, using null for anything not stated in the document:
claimId, patientId, patientName, payer, procedure, procedureCode, diagnosisCode, denialCode,
denialReason, eobExplanation, amount (number, billed amount), dateOfService, provider.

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
    data = {}
    claim_id_m = re.search(r"\b(CLM-[A-Za-z0-9\-]+)\b", text, re.IGNORECASE)
    amount_m = re.search(r"\$\s*([\d,]+\.?\d*)", text)
    denial_m = re.search(r"\b(CO|PR|OA|PI)[\s-]?(\d{1,3})\b", text, re.IGNORECASE)
    if claim_id_m:
        data["claimId"] = claim_id_m.group(1)
    if amount_m:
        try:
            data["amount"] = float(amount_m.group(1).replace(",", ""))
        except ValueError:
            pass
    if denial_m:
        data["denialCode"] = f"{denial_m.group(1).upper()}-{denial_m.group(2)}"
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

        if isinstance(provider, MockLLMProvider):
            candidates, source_label = _heuristic_fields(text), "heuristic"
        else:
            raw = provider.complete(
                system_prompt="You extract structured data from healthcare claim documents. "
                              "You only report values that are written in the document.",
                user_prompt=LLM_EXTRACTION_PROMPT.format(text=text[:6000]),
                max_tokens=800,
            )
            candidates, source_label = parse_llm_json(raw) or {}, "llm"

        for field, value in candidates.items():
            if field not in current_result or current_result[field] is not None or value in (None, ""):
                continue
            if field == "amount":
                try:
                    value = float(str(value).replace(",", "").replace("$", ""))
                except ValueError:
                    rejected.append({"field": field, "value": value, "reason": "not a number"})
                    continue
            if source_label == "llm" and not is_grounded(value, text):
                rejected.append({"field": field, "value": value, "reason": "not found in document text"})
                continue
            current_result[field] = value
            sources[field] = source_label

        _recompute_confidence(current_result)
        current_result["extractedByNLP"] = any(v != "regex" for v in sources.values())
    except Exception as err:
        logger.warning("LLM NLP extraction fallback skipped: %s", err)

    return current_result


def _extract_denial_date(text: str):
    match = re.search(DENIAL_DATE_PATTERN, text, re.IGNORECASE)
    return _clean(match.group(1)) if match else None


def parse_claim_text(text: str) -> dict:
    """Parse a raw EOB/claim text blob into structured fields using regex + LLM NLP fallback."""
    result = {}
    for field, pattern in FIELD_PATTERNS.items():
        match = re.search(pattern, text, re.IGNORECASE)
        result[field] = _clean(match.group(1)) if match else None

    if result.get("amount"):
        try:
            result["amount"] = float(str(result["amount"]).replace(",", ""))
        except ValueError:
            result["amount"] = None

    eob_match = re.search(EOB_EXPLANATION_PATTERN, text, re.IGNORECASE | re.DOTALL)
    result["eobExplanation"] = _clean(eob_match.group(1)) if eob_match else None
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

    return result


def parse_claim_json(payload: dict) -> dict:
    """Normalize an already-structured JSON claim upload."""
    result = {field: payload.get(field) for field in FIELD_PATTERNS.keys()}
    result["eobExplanation"] = payload.get("eobExplanation")
    result["extractionWarnings"] = [f for f, v in result.items() if v is None]
    result["denialDate"] = payload.get("denialDate")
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
        "claimId": "claimid",
        "payer": "payer",
        "procedure": "procedure",
        "procedureCode": "procedurecode",
        "diagnosisCode": "diagnosiscode",
        "denialCode": "denialcode",
        "denialReason": "denialreason",
        "amount": "amount",
        "dateOfService": "dateofservice",
        "provider": "provider",
        "patientName": "patientname",
        "patientId": "patientid",
    }
    result = {field: normalized.get(key) for field, key in mapping.items()}
    if result.get("amount") is not None:
        try:
            result["amount"] = float(str(result["amount"]).replace(",", "").replace("$", ""))
        except ValueError:
            result["amount"] = None
    result["eobExplanation"] = normalized.get("eobexplanation")
    result["denialDate"] = normalized.get("denialdate")
    result["extractionWarnings"] = [f for f in mapping if result.get(f) is None]
    result["extractionConfidence"] = round(1 - (len(result["extractionWarnings"]) / len(mapping)), 2)
    result["extractedByNLP"] = False
    return result
