"""
RequirementMatcher: deterministic + confidence-scored matching between
policy requirements (from requirement_extractor) and structured clinical
evidence (from clinical_extractor).

Design principle (spec section 13): "Do not automatically mark missing
evidence as satisfied." Every requirement starts as NOT_FOUND; it is only
promoted to MATCH/PARTIAL if a corresponding, explicit piece of clinical
evidence exists. Confidence scores are derived from how directly the
evidence field maps to the requirement's inferred label plus simple
numeric checks (e.g. duration in weeks meets the policy's threshold).
"""

import re
from typing import Dict, Any, List

STATUS_MATCH = "MATCH"
STATUS_PARTIAL = "PARTIAL"
STATUS_NOT_FOUND = "NOT_FOUND"
STATUS_CONFLICT = "CONFLICT"


# Investigation labels (clinical_extractor.INVESTIGATION_PATTERNS) and how a policy names them.
INVESTIGATION_NAMES = [
    ("MRI", r"\bMRI\b|magnetic resonance"),
    ("CT scan", r"\bCT\b|computed tomography"),
    ("X-ray", r"x-?ray|radiograph"),
    ("nerve conduction / EMG", r"nerve conduction|\bEMG\b|\bNCV\b"),
    ("ECG", r"\bECG\b|\bEKG\b|electrocardiogra"),
    ("echocardiography", r"echocardiogra|\becho\b"),
    ("angiography", r"angiogra"),
    ("ultrasound", r"ultrasound|\bUSG\b|sonograph"),
    ("laboratory tests", r"laboratory|lab report|blood test|enzyme|troponin|HbA1c"),
]


_WORD_TO_NUM = {"two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "eight": 8, "ten": 10, "twelve": 12}


def _weeks_in(text: str):
    m = re.search(r"(\d+|two|three|four|five|six|eight|ten|twelve)\s*\)?\s*weeks?", text, re.IGNORECASE)
    if not m:
        return None
    v = m.group(1).lower()
    return int(v) if v.isdigit() else _WORD_TO_NUM[v]


def _conservative_shortfalls(req_text: str, treatments, sources) -> list:
    """Ways the documented conservative care falls short of what the policy asks for."""
    t = req_text.lower()
    out = []
    needs_physio = bool(re.search(r"physiotherapy|physical therapy", t))
    needs_drug = bool(re.search(r"nsaid|pharmacologic|drug trial|medication", t))
    combined = bool(re.search(r"together with|\band\s+a\s+trial|\bas well as\b|\band\b.{0,20}(?:nsaid|pharmacologic)", t))
    has_physio = "physical therapy" in treatments or "home exercise program" in treatments
    has_drug = "NSAID medication" in treatments
    if combined and needs_physio and needs_drug:
        if not has_physio:
            out.append("no supervised physiotherapy documented")
        if not has_drug:
            out.append("no drug trial documented")
    if needs_physio and has_physio:
        need_w = _weeks_in(re.split(r"together with|and a trial", req_text, flags=re.IGNORECASE)[0])
        got = [_weeks_in(s.get("snippet", "")) for s in sources if s.get("label") == "physical therapy"]
        got = [g for g in got if g]
        if need_w and got and max(got) < need_w:
            out.append(f"physiotherapy {max(got)} weeks vs {need_w} required")
    return out


def _hours_limit(requirement_text: str):
    """'within 24 hours' -> 24; 'within 2 days' -> 48; None if no limit is stated."""
    m = re.search(r"within\s+(\d+)\s*(hours?|hrs?|days?)", requirement_text, re.IGNORECASE)
    if not m:
        return None
    n = int(m.group(1))
    return n * 24 if m.group(2).lower().startswith("day") else n


def _rupee_limit(requirement_text: str):
    """A per-day rupee cap stated in the requirement, e.g. 'Rs. 5,000 per day'."""
    m = re.search(r"(?:Rs\.?|INR|₹)\s*([\d,]+)", requirement_text)
    return int(m.group(1).replace(",", "")) if m else None


def _src(evidence, key):
    s = evidence.get("sources", {}).get(key)
    if isinstance(s, list):
        return s[0].get("page") if s else None
    if isinstance(s, dict):
        return s.get("page")
    return s


def _duration_weeks(duration_str: str) -> float:
    if not duration_str:
        return 0
    m = re.match(r"(\d+)\s*(week|month|day)", duration_str)
    if not m:
        return 0
    n, unit = int(m.group(1)), m.group(2)
    return n * (4.345 if unit == "month" else 1 if unit == "week" else 1 / 7)


def _threshold_weeks(requirement_text: str) -> float:
    m = re.search(r"(\d+)\s*\)?\s*weeks?", requirement_text, re.IGNORECASE)
    return float(m.group(1)) if m else 6.0  # default policy convention in this domain


def match_requirement(requirement: Dict[str, Any], evidence: Dict[str, Any]) -> Dict[str, Any]:
    label = requirement["label"]
    result = {
        "requirementId": requirement["requirementId"],
        "requirement": requirement["text"],
        "label": label,
        "section": requirement["section"],
        "page": requirement["page"],
        "patientEvidence": None,
        "status": STATUS_NOT_FOUND,
        "confidence": 0,
        "source": None,
    }

    if label == "symptom_duration":
        if evidence.get("duration"):
            needed = _threshold_weeks(requirement["text"])
            actual = _duration_weeks(evidence["duration"])
            result["patientEvidence"] = f"Patient has symptoms for {evidence['duration']}"
            result["source"] = evidence.get("sources", {}).get("duration")
            if actual >= needed:
                result["status"] = STATUS_MATCH
                result["confidence"] = 98
            elif actual > 0:
                result["status"] = STATUS_PARTIAL
                result["confidence"] = 55
            else:
                result["status"] = STATUS_NOT_FOUND

    elif label == "conservative_treatment":
        treatments = evidence.get("conservative_treatment", [])
        if treatments:
            result["patientEvidence"] = "; ".join(treatments)
            src = evidence.get("sources", {}).get("conservative_treatment")
            result["source"] = src[0]["page"] if src else None
            shortfalls = _conservative_shortfalls(requirement["text"], treatments, src or [])
            if shortfalls:
                result["status"] = STATUS_PARTIAL
                result["confidence"] = 60
                result["patientEvidence"] += " — " + "; ".join(shortfalls)
            else:
                result["status"] = STATUS_MATCH
                result["confidence"] = 96 if len(treatments) >= 2 else 80

    elif label == "treatment_failure":
        if evidence.get("treatment_failed"):
            snippet = evidence.get("sources", {}).get("treatment_failed", {}).get("snippet", "")
            result["patientEvidence"] = f"Conservative treatment documented as unsuccessful ({snippet})" if snippet else "Conservative treatment failed"
            result["status"] = STATUS_MATCH
            result["confidence"] = 91
            result["source"] = evidence.get("sources", {}).get("treatment_failed", {}).get("page")
        elif evidence.get("conservative_treatment"):
            result["patientEvidence"] = "Conservative treatment attempted; outcome not explicitly documented"
            result["status"] = STATUS_PARTIAL
            result["confidence"] = 45

    elif label == "physician_documentation":
        if evidence.get("physician_recommendation"):
            result["patientEvidence"] = f"Physician recommendation on file: {evidence['physician_recommendation']}"
            result["status"] = STATUS_MATCH
            result["confidence"] = 99
            result["source"] = evidence.get("sources", {}).get("physician_recommendation")

    elif label == "investigation":
        found = evidence.get("investigations") or []
        named = [lab for lab, pat in INVESTIGATION_NAMES if re.search(pat, requirement["text"], re.IGNORECASE)]
        relevant = [f for f in found if not named or f in named]
        snippets = [s["snippet"] for s in evidence.get("sources", {}).get("investigations", []) if s["label"] in (relevant or found)][:2]
        if relevant:
            result["patientEvidence"] = "Investigations on file: " + "; ".join(snippets or relevant)
            result["status"] = STATUS_MATCH
            result["confidence"] = 92 if len(relevant) >= 2 else 85
            result["source"] = _src(evidence, "investigations")
        elif found:
            # Some work-up is documented, but not the investigation the policy names.
            result["patientEvidence"] = ("Other investigations on file (" + ", ".join(found) +
                                         "); the report named in this condition was not found")
            result["status"] = STATUS_PARTIAL
            result["confidence"] = 50
            result["source"] = _src(evidence, "investigations")

    elif label == "pre_authorisation":
        text = requirement["text"]
        limit_hours = _hours_limit(text)
        intimated = evidence.get("intimation_hours")
        emergency = evidence.get("emergency_admission")
        about_emergency = bool(re.search(r"emergenc|intimat", text, re.IGNORECASE))
        if evidence.get("pre_authorisation"):
            result["patientEvidence"] = f"Pre-authorisation reference {evidence['pre_authorisation']} documented"
            result["status"] = STATUS_MATCH
            result["confidence"] = 95
            result["source"] = _src(evidence, "pre_authorisation")
        elif emergency and intimated is not None:
            within = limit_hours is None or intimated <= limit_hours
            limit_txt = f" (policy limit {limit_hours} hours)" if limit_hours is not None else ""
            if about_emergency:
                result["patientEvidence"] = f"Emergency admission; insurer intimated within {intimated} hours{limit_txt}"
            else:
                # A planned-admission pre-authorisation rule does not apply to an
                # emergency admission that was intimated in time.
                result["patientEvidence"] = (f"Emergency admission, so planned pre-authorisation does not apply; "
                                             f"insurer intimated within {intimated} hours{limit_txt}")
            result["status"] = STATUS_MATCH if within else STATUS_CONFLICT
            result["confidence"] = 90 if within else 85
            result["source"] = _src(evidence, "intimation_hours")
        elif emergency:
            result["patientEvidence"] = ("Emergency admission documented; confirm the insurer was intimated "
                                         "within the policy's time limit")
            result["status"] = STATUS_PARTIAL
            result["confidence"] = 60
            result["source"] = _src(evidence, "emergency_admission")

    elif label == "room_category":
        category, rent = evidence.get("room_category"), evidence.get("room_rent_per_day")
        limit = _rupee_limit(requirement["text"])
        if rent is not None and limit is not None:
            result["patientEvidence"] = f"Room rent ₹{rent:,} per day{f' ({category})' if category else ''} against a ₹{limit:,} limit"
            result["source"] = _src(evidence, "room_rent_per_day")
            if rent <= limit:
                result["status"], result["confidence"] = STATUS_MATCH, 95
            else:
                result["status"], result["confidence"] = STATUS_CONFLICT, 90
        elif category:
            result["patientEvidence"] = f"Room category documented: {category}; per-day rent not stated"
            result["status"] = STATUS_PARTIAL
            result["confidence"] = 60
            result["source"] = _src(evidence, "room_category")

    elif label == "ped_disclosure":
        if evidence.get("ped_disclosed"):
            result["patientEvidence"] = "Condition disclosed at proposal: " + evidence["sources"]["ped_disclosed"]["snippet"]
            result["status"] = STATUS_MATCH
            result["confidence"] = 90
            result["source"] = _src(evidence, "ped_disclosed")
        elif evidence.get("first_diagnosed"):
            result["patientEvidence"] = (f"First diagnosed {evidence['first_diagnosed']}; "
                                         "verify against the policy inception date")
            result["status"] = STATUS_PARTIAL
            result["confidence"] = 50
            result["source"] = _src(evidence, "first_diagnosed")

    else:
        result["patientEvidence"] = "Documentation not found in the provided records."
        result["status"] = STATUS_NOT_FOUND
        result["confidence"] = 0

    if result["status"] == STATUS_NOT_FOUND and result["patientEvidence"] is None:
        result["patientEvidence"] = "Documentation not found in the provided records."

    return result


def match_all_requirements(requirements: List[Dict[str, Any]], evidence: Dict[str, Any]) -> List[Dict[str, Any]]:
    return [match_requirement(r, evidence) for r in requirements]
