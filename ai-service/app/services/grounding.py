"""
Grounding checks for LLM-assisted extraction.

When the regex extractors miss a field, an LLM may be asked to find it. An
LLM can return a value that looks plausible but never appears in the
document, so every value it returns is checked here against the source text
before it is accepted. Anything that can't be traced back to the document is
rejected and reported, never silently merged.
"""

import json
import re
from typing import Any, Optional

_NUMBER_RE = re.compile(r"\d[\d,]*\.?\d*")


def normalize_text(text: str) -> str:
    """Lowercase, unify dashes/quotes, and collapse whitespace so line wraps
    and typographic differences don't defeat a verbatim match."""
    text = (text or "").lower()
    text = text.replace("—", "-").replace("–", "-")
    text = text.replace("“", '"').replace("”", '"').replace("’", "'")
    return " ".join(text.split())


def _numbers_in(text: str) -> set:
    out = set()
    for raw in _NUMBER_RE.findall(text or ""):
        try:
            out.add(round(float(raw.replace(",", "")), 2))
        except ValueError:
            continue
    return out


def is_grounded(value: Any, source_text: str) -> bool:
    """True if `value` can be found in `source_text`.

    Numbers must equal a number printed in the text ("₹1,24,000.00" grounds
    124000). Strings must appear verbatim after normalization, or — for
    multi-word values — have at least 80% of their words present, which
    tolerates the LLM dropping a parenthetical or trailing punctuation.
    """
    if value is None or value == "":
        return False
    if isinstance(value, bool):
        return False
    if isinstance(value, (int, float)):
        return round(float(value), 2) in _numbers_in(source_text)

    needle = normalize_text(str(value)).strip(" .,;:\"'")
    if not needle:
        return False
    haystack = normalize_text(source_text)
    if needle in haystack:
        return True

    words = re.findall(r"[a-z0-9]+", needle)
    if len(words) < 2:
        return False
    hay_words = set(re.findall(r"[a-z0-9]+", haystack))
    present = sum(1 for w in words if w in hay_words)
    return present / len(words) >= 0.8


def parse_llm_json(raw: str) -> Optional[dict]:
    """Parse a JSON object out of an LLM response, tolerating code fences
    and leading/trailing prose. Returns None if nothing parseable is found."""
    if not raw:
        return None
    cleaned = raw.strip().replace("```json", "").replace("```", "").strip()
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except (ValueError, TypeError):
        pass
    start, end = cleaned.find("{"), cleaned.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        parsed = json.loads(cleaned[start:end + 1])
        return parsed if isinstance(parsed, dict) else None
    except (ValueError, TypeError):
        return None
