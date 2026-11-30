"""Evidence types beyond spine surgery (investigations, pre-authorisation,
room category / rent caps, pre-existing disease disclosure), traced from raw
policy and note text all the way to a match status."""
from app.extraction.requirement_extractor import extract_requirements
from app.services.clinical_extractor import extract_clinical_evidence
from app.services.requirement_matcher import (
    match_all_requirements, STATUS_MATCH, STATUS_PARTIAL, STATUS_NOT_FOUND, STATUS_CONFLICT,
)
from app.services.claim_parser import parse_claim_text

POLICY = (
    "4.1 Coronary angioplasty is payable only if an ECG and a coronary angiography report are on file. "
    "4.2 For planned admissions, pre-authorisation must be obtained at least 48 hours prior to admission. "
    "4.3 Room rent is payable up to Rs. 5,000 per day; associated charges are reduced proportionately. "
    "4.4 Pre-existing diseases are covered only if disclosed in the proposal form."
)


def _requirements():
    return extract_requirements([{"text": POLICY, "section": "4. Conditions", "page": 3, "policyName": "Kaveri PTCA"}])


def _by_label(results):
    return {r["label"]: r for r in results}


def test_policy_conditions_are_extracted_with_labels_even_with_rs_abbreviation():
    labels = [r["label"] for r in _requirements()]
    assert labels == ["investigation", "pre_authorisation", "room_category", "ped_disclosure"]
    room = next(r for r in _requirements() if r["label"] == "room_category")
    # "Rs." must not end the sentence early.
    assert "5,000 per day" in room["text"]


def test_strong_cardiac_note_matches_every_condition():
    note = (
        "Discharge summary. ECG showed ST depression in V4-V6. Coronary angiography revealed 90% LAD stenosis. "
        "Pre-authorisation reference no. PA-2026-11873 approved on 02/10/2026. "
        "Admitted in a twin-sharing room at Rs. 4,500 per day. "
        "Hypertension was disclosed in the proposal form at inception."
    )
    ev = extract_clinical_evidence(note)
    assert {"ECG", "angiography"} <= set(ev["investigations"])
    assert ev["pre_authorisation"] == "PA-2026-11873"
    assert ev["room_rent_per_day"] == 4500
    assert ev["ped_disclosed"] is True
    got = _by_label(match_all_requirements(_requirements(), ev))
    assert {k: v["status"] for k, v in got.items()} == {
        "investigation": STATUS_MATCH, "pre_authorisation": STATUS_MATCH,
        "room_category": STATUS_MATCH, "ped_disclosure": STATUS_MATCH,
    }


def test_room_rent_above_the_cap_is_a_conflict_and_emergency_is_partial():
    note = (
        "Patient was brought to the emergency department with chest pain. ECG done. "
        "Shifted to a deluxe single room at Rs. 9,000 per day."
    )
    ev = extract_clinical_evidence(note)
    got = _by_label(match_all_requirements(_requirements(), ev))
    assert got["room_category"]["status"] == STATUS_CONFLICT
    assert "9,000" in got["room_category"]["patientEvidence"] and "5,000" in got["room_category"]["patientEvidence"]
    assert got["pre_authorisation"]["status"] == STATUS_PARTIAL   # emergency: intimation still to confirm
    assert got["investigation"]["status"] == STATUS_MATCH         # ECG is one of the named tests
    assert got["ped_disclosure"]["status"] == STATUS_NOT_FOUND


def test_negated_or_missing_evidence_is_not_counted():
    note = "No ECG was performed. Pre-authorisation was not obtained. Room category not recorded."
    ev = extract_clinical_evidence(note)
    assert "ECG" not in ev["investigations"]
    assert not ev.get("pre_authorisation")
    got = _by_label(match_all_requirements(_requirements(), ev))
    assert got["investigation"]["status"] == STATUS_NOT_FOUND
    assert got["pre_authorisation"]["status"] == STATUS_NOT_FOUND


def test_admin_evidence_does_not_change_clinical_completeness():
    base = "Patient has had low back pain for 10 weeks. Physiotherapy for 6 weeks failed."
    with_admin = base + " Pre-authorisation reference PA-77812. Room rent Rs. 3,000 per day. ECG normal."
    a, b = extract_clinical_evidence(base), extract_clinical_evidence(with_admin)
    assert a.get("completeness") == b.get("completeness")


def test_parser_reads_hospital_letter_variants():
    letter = (
        "Insurer: Kaveri Health Insurance Co. Ltd.\n"
        "Claim No: CLM-2026-044\n"
        "Member / Patient ID: MEM-88120\n"
        "Patient Name: Asha Pillai\n"
        "Treatment / Procedure: Coronary Angioplasty (PTCA)\n"
        "Package : PKG CAR-0110\n"
        "Reason code: ROOM-RENT-CAP\n"
        "Claimed amount: Rs. 3,40,000\n"
        "Date of admission: 03/10/2026\n"
    )
    r = parse_claim_text(letter)
    assert r["claimId"] == "CLM-2026-044"
    assert r["patientId"] == "MEM-88120"
    assert r["procedure"].startswith("Coronary Angioplasty")
    assert r["procedureCode"] == "PKG CAR-0110"
    assert r["denialCode"] == "ROOM-RENT-CAP"
    assert r["payer"].startswith("Kaveri Health Insurance")


def test_several_clinical_documents_are_read_together_with_unique_pages():
    """A report uploaded later to fix a gap must be read with the original notes."""
    from app.services.document_processor import combine_documents
    notes = "--- PAGE 1 ---\nPatient has had low back pain for 10 weeks.\n--- PAGE 2 ---\nPhysiotherapy for 6 weeks failed."
    later = "Surgeon's letter. I recommend lumbar microdiscectomy given failed conservative care."
    text, page_map = combine_documents([notes, later])
    assert page_map == [{"document": 0, "firstPage": 1, "lastPage": 2}, {"document": 1, "firstPage": 3, "lastPage": 3}]
    ev = extract_clinical_evidence(text)
    assert ev["duration"] and ev["treatment_failed"]
    assert ev["physician_recommendation"]
    assert ev["sources"]["physician_recommendation"] == 3


def test_evidence_endpoint_accepts_several_files(tmp_path):
    from fastapi.testclient import TestClient
    from app.main import app
    a, b = tmp_path / "a.txt", tmp_path / "b.txt"
    a.write_text("Patient has had neck pain for 12 weeks. Physiotherapy for 8 weeks without relief.")
    b.write_text("ECG showed normal sinus rhythm. Surgery is recommended.")
    with TestClient(app) as client:
        r = client.post("/ai/extract-clinical-evidence", json={"filePaths": [str(a), str(b)]})
    assert r.status_code == 200, r.text
    data = r.json()["data"]
    assert [d["firstPage"] for d in data["documentPages"]] == [1, 2]
    assert "ECG" in data["investigations"]


def test_ocr_amount_without_rupee_sign_is_flagged_for_review():
    from app.services.document_processor import OCRText
    from app.services.claim_parser import parse_claim_text
    scanned = OCRText("Claim No: CLM-2026-303\nInsurer: Matrika Health Insurance Ltd.\nProcedure: LSCS\n"
                      "ICD-10 Code: 032.1\nRejection Code: ROOM-RENT-CAP\nClaimed Amount: 21,20,000.00\n")
    r = parse_claim_text(scanned)
    fields = {w["field"] for w in r["warnings"]}
    assert {"amount", "diagnosisCode", None} <= fields
    assert r["needsReview"] is True
    # The same letter as a text PDF (₹ present, not OCR) needs no review.
    clean = parse_claim_text("Claim No: CLM-2026-303\nInsurer: Matrika Health Insurance Ltd.\nProcedure: LSCS\n"
                             "ICD-10 Code: O32.1\nRejection Code: ROOM-RENT-CAP\nClaimed Amount: ₹1,20,000.00\n")
    assert clean["warnings"] == [] and clean["needsReview"] is False


def test_emergency_intimation_within_the_limit_satisfies_preauth_rules():
    from app.services.requirement_matcher import match_requirement
    ev = extract_clinical_evidence(
        "Patient admitted through the emergency department with chest pain. "
        "Insurer intimated by the hospital within 6 hours of admission.")
    assert ev["intimation_hours"] == 6
    planned = {"requirementId": "R1", "label": "pre_authorisation", "section": "2.1", "page": 1,
               "text": "Cashless pre-authorisation must be obtained before a planned PTCA admission."}
    emergency = dict(planned, requirementId="R2",
                     text="For an emergency admission the insurer must be intimated within 24 hours of admission.")
    strict = dict(emergency, requirementId="R3", text="Emergency admissions must be intimated within 4 hours.")
    assert match_requirement(planned, ev)["status"] == STATUS_MATCH
    assert match_requirement(emergency, ev)["status"] == STATUS_MATCH
    assert match_requirement(strict, ev)["status"] == STATUS_CONFLICT


def test_physiotherapy_weeks_rule_is_a_conservative_treatment_rule():
    reqs = extract_requirements([{"text": "The insured person must have completed at least six (6) weeks of physiotherapy "
                                          "together with a trial of NSAIDs. Knee pain must have persisted for at least "
                                          "twelve (12) weeks.", "section": "2", "page": 1, "policyName": "P"}])
    assert [r["label"] for r in reqs] == ["conservative_treatment", "symptom_duration"]


def test_documentation_completeness_follows_the_policy_not_spine_fields():
    from app.services.scoring import compute_appealability_score
    matched = [{"label": l, "status": "MATCH", "confidence": 95, "requirementId": l}
               for l in ("investigation", "pre_authorisation", "room_category", "ped_disclosure")]
    s = compute_appealability_score(matched, evidence_completeness=0.2, denial_code_known=True)
    assert s["breakdown"]["documentationCompleteness"]["value"] == 100
    assert s["classification"] == "Strong"


def test_a_conflict_keeps_a_case_below_strong():
    from app.services.scoring import compute_appealability_score
    matched = [{"label": l, "status": "MATCH", "confidence": 95, "requirementId": l}
               for l in ("investigation", "pre_authorisation", "physician_documentation")]
    matched.append({"label": "room_category", "status": "CONFLICT", "confidence": 90, "requirementId": "room"})
    s = compute_appealability_score(matched, evidence_completeness=1.0, denial_code_known=True)
    assert s["score"] == 79.9 and s["classification"] == "Moderate"
    assert "conflict" in s["conflictCap"]
