"""
GapAdvisor: turns NOT_FOUND / PARTIAL requirements into an actionable
"what to collect next" checklist, and shows how much each fix would move
the appealability score.

The score projections re-run the real scoring function
(scoring.compute_appealability_score) with the gap marked as satisfied, so
the "what-if" numbers use exactly the same weights as the live score. They
assume the collected document fully satisfies the requirement, which a
reviewer still has to confirm.
"""

from typing import Any, Dict, List

from app.extraction.requirement_extractor import _infer_label
from app.services.scoring import compute_appealability_score

# Clinical-evidence field each requirement label depends on. Supplying the
# document also fills that field, which raises documentationCompleteness.
LABEL_TO_EVIDENCE_FIELD = {
    "symptom_duration": "duration",
    "conservative_treatment": "conservative_treatment",
    "treatment_failure": "treatment_failed",
    "physician_documentation": "physician_recommendation",
}

# Each of the 5 fields in clinical_extractor._score_completeness is worth 1/5.
COMPLETENESS_PER_FIELD = 0.2

# Confidence assumed for a gap once the requested document is on file.
RESOLVED_CONFIDENCE = 90

RECOMMENDED_DOCUMENTS = {
    "symptom_duration": [
        "Dated clinical notes showing when symptoms began and that they persisted past the policy's minimum duration",
        "Initial visit note plus at least one follow-up note",
    ],
    "conservative_treatment": [
        "Physical therapy notes or discharge summary with dates and number of sessions",
        "Medication history (e.g. NSAIDs, muscle relaxants) with start dates and dosages",
    ],
    "treatment_failure": [
        "Follow-up note stating that conservative treatment did not produce adequate improvement",
        "PT discharge summary with outcome measures (pain scores, functional status)",
    ],
    "physician_documentation": [
        "Signed letter of medical necessity from the ordering physician",
        "Physician order with clinical rationale for the requested service",
    ],
    "investigation": [
        "Imaging or laboratory reports cited by the treating doctor (MRI/CT/X-ray, ECG, blood tests) with dates",
        "Radiologist's or pathologist's signed report, not just the film or summary",
    ],
    "pre_authorisation": [
        "Cashless pre-authorisation approval letter with its reference number",
        "If admitted as an emergency: casualty notes and proof the insurer/TPA was intimated within the policy's time limit",
    ],
    "room_category": [
        "Itemised bill showing the room category and per-day room rent",
        "Hospital tariff card for the room category, and the policy's room-rent clause",
    ],
    "ped_disclosure": [
        "Copy of the proposal form showing the condition was disclosed",
        "Earliest consultation or prescription showing when the condition was first diagnosed (after policy inception)",
    ],
    "general": [
        "Documentation that directly addresses this requirement's wording",
    ],
}


def _evidence_has(evidence: Dict[str, Any], field: str) -> bool:
    return bool((evidence or {}).get(field))


def _project(
    matched: List[Dict[str, Any]],
    evidence: Dict[str, Any],
    base_completeness: float,
    denial_code_known: bool,
    resolve_ids: set,
) -> Dict[str, Any]:
    projected = []
    newly_filled = set()
    for r in matched:
        if r["requirementId"] in resolve_ids:
            projected.append({**r, "status": "MATCH", "confidence": max(r.get("confidence") or 0, RESOLVED_CONFIDENCE)})
            field = LABEL_TO_EVIDENCE_FIELD.get(r["label"])
            if field and not _evidence_has(evidence, field):
                newly_filled.add(field)
        else:
            projected.append(r)
    completeness = min(1.0, base_completeness + COMPLETENESS_PER_FIELD * len(newly_filled))
    return compute_appealability_score(projected, completeness, denial_code_known)


def advise_gaps(
    matched_requirements: List[Dict[str, Any]],
    clinical_evidence: Dict[str, Any],
    denial_code_known: bool,
    denial_info: Dict[str, Any] = None,
) -> Dict[str, Any]:
    matched = [
        {**r, "label": r.get("label") or _infer_label(r.get("requirement", ""))}
        for r in matched_requirements
    ]
    base_completeness = (clinical_evidence or {}).get("extractionCompleteness") or 0
    baseline = compute_appealability_score(matched, base_completeness, denial_code_known)

    gaps = []
    for r in matched:
        if r["status"] not in ("NOT_FOUND", "PARTIAL", "CONFLICT"):
            continue
        projected = _project(matched, clinical_evidence, base_completeness, denial_code_known, {r["requirementId"]})
        gaps.append({
            "requirementId": r["requirementId"],
            "requirement": r["requirement"],
            "label": r["label"],
            "status": r["status"],
            "section": r.get("section"),
            "page": r.get("page"),
            "currentEvidence": r.get("patientEvidence"),
            "recommendedDocuments": RECOMMENDED_DOCUMENTS.get(r["label"], RECOMMENDED_DOCUMENTS["general"]),
            "scoreIfResolved": projected["score"],
            "classificationIfResolved": projected["classification"],
            "scoreDelta": round(projected["score"] - baseline["score"], 1),
        })

    gaps.sort(key=lambda g: g["scoreDelta"], reverse=True)

    all_resolved = (
        _project(matched, clinical_evidence, base_completeness, denial_code_known, {g["requirementId"] for g in gaps})
        if gaps else baseline
    )

    return {
        "baselineScore": baseline["score"],
        "baselineClassification": baseline["classification"],
        "gaps": gaps,
        "scoreIfAllResolved": all_resolved["score"],
        "classificationIfAllResolved": all_resolved["classification"],
        "denialDocuments": list((denial_info or {}).get("requiredDocuments") or []),
        "note": (
            "Projected scores assume each collected document fully satisfies its requirement. "
            "Re-run Analyze Claim after uploading new documentation to get the actual score."
        ),
    }
