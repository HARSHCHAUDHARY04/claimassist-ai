"""Hindi copy of the appeal and the Insurance Ombudsman complaint."""
from datetime import date, timedelta

from fastapi.testclient import TestClient

from app.main import app
from app.generation.escalation import build_hindi_appeal, build_ombudsman_complaint, ombudsman_eligibility

CLAIM = {"claimId": "CLM-2026-004", "patientName": "Priya Nair (Synthetic)", "patientId": "PT-10048",
         "payer": "Kaveri Health Insurance Co. Ltd.", "procedure": "Anterior Cervical Discectomy and Fusion (C5-C6)",
         "amount": 285000, "dateOfService": "2026-09-15", "provider": "Lakeview Spine and Neuro Hospital, Kochi"}
DENIAL = {"code": "MED-NEC", "category": "Hospitalisation Not Medically Necessary", "explanation": "Not necessary."}
SECTIONS = [{"policyName": "Kaveri Cervical Spine Surgery Policy", "section": "Section 3.1 — Duration of Symptoms", "page": 2, "text": "..."}]
MATCHED = [
    {"requirement": "Neck pain must have persisted for at least six (6) weeks", "section": "Section 3.1 — Duration of Symptoms",
     "page": 2, "status": "MATCH", "confidence": 98, "patientEvidence": "Patient has symptoms for 12 weeks", "source": 1, "label": "symptom_duration"},
    {"requirement": "Physiotherapy of at least four weeks", "section": "Section 3.2 — Conservative Care",
     "page": 2, "status": "NOT_FOUND", "confidence": 0, "patientEvidence": None, "source": None, "label": "conservative_treatment"},
]
SCORE = {"score": 72.5, "classification": "Moderate", "disclaimer": "Not a probability."}


def test_hindi_letter_keeps_facts_and_citations():
    out = build_hindi_appeal(CLAIM, DENIAL, SECTIONS, MATCHED, SCORE)
    text = out["content"]
    assert out["language"] == "hi"
    assert "शिकायत निवारण अधिकारी" in text and "दावा संख्या: CLM-2026-004" in text
    assert "₹2,85,000.00" in text and "MED-NEC" in text
    # evidence and requirements are quoted verbatim, with citations
    assert '"Patient has symptoms for 12 weeks" [Clinical Note, Page 1]' in text
    assert "[Kaveri Cervical Spine Surgery Policy, Section 3.1 — Duration of Symptoms, Page 2]" in text
    assert "अभिलेखों में नहीं मिला" in text  # NOT_FOUND stays explicit
    assert "72.5%" in text and "मध्यम" in text


def test_ombudsman_eligibility_waits_one_month_for_a_reply():
    today = date(2026, 11, 23)
    early = ombudsman_eligibility(CLAIM, {"submittedAt": "2026-11-10", "outcome": "PENDING"}, today)
    assert early["eligible"] is False and "reply period" in early["reasons"][0]
    late = ombudsman_eligibility(CLAIM, {"submittedAt": "2026-10-01", "outcome": "PENDING"}, today)
    assert late["eligible"] is True and late["trigger"] == "no reply within one month"
    assert late["filingDeadline"] == (date(2026, 10, 31) + timedelta(days=365)).isoformat()


def test_ombudsman_eligibility_limits():
    today = date(2026, 11, 23)
    big = dict(CLAIM, amount=60_00_000)
    assert ombudsman_eligibility(big, {"submittedAt": "2026-09-01", "outcome": "LOST", "outcomeRecordedAt": "2026-10-01"}, today)["eligible"] is False
    stale = ombudsman_eligibility(CLAIM, {"submittedAt": "2025-01-01", "outcome": "LOST", "outcomeRecordedAt": "2025-02-01"}, today)
    assert stale["eligible"] is False and "one-year" in stale["reasons"][0]
    assert ombudsman_eligibility(CLAIM, {}, today)["eligible"] is False
    assert ombudsman_eligibility(CLAIM, {"submittedAt": "2026-09-01", "outcome": "WON"}, today)["eligible"] is False


def test_ombudsman_complaint_for_partial_settlement_claims_the_balance():
    g = {"submittedAt": "2026-10-01", "outcome": "PARTIAL", "recoveredAmount": 85000, "outcomeRecordedAt": "2026-10-20"}
    out = build_ombudsman_complaint(CLAIM, DENIAL, SECTIONS, MATCHED, SCORE, g)
    text = out["content"]
    assert "Rule 14 of the Insurance Ombudsman Rules, 2017" in text
    assert "₹2,00,000.00" in text  # 2,85,000 claimed - 85,000 paid
    assert "does not exceed ₹50 lakh" in text and "Kaveri Health Insurance Co. Ltd." in text
    assert "Patient has symptoms for 12 weeks [Clinical Note, Page 1]" in text
    assert "Physiotherapy of at least four weeks" in text  # listed as missing, not invented
    assert out["eligibility"]["eligible"] is True


def test_endpoints():
    client = TestClient(app)
    body = {"claim": CLAIM, "denialInfo": DENIAL, "policySections": SECTIONS, "matchedRequirements": MATCHED, "appealability": SCORE}
    r = client.post("/ai/translate-appeal", json={**body, "language": "hi"})
    assert r.status_code == 200 and "दावा संख्या" in r.json()["data"]["content"]
    assert client.post("/ai/translate-appeal", json={**body, "language": "fr"}).status_code == 422
    r = client.post("/ai/ombudsman-complaint", json={**body, "grievance": {"submittedAt": "2026-09-01", "outcome": "LOST"}})
    assert r.status_code == 200 and "Insurance Ombudsman" in r.json()["data"]["content"]
