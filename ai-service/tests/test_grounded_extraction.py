import pytest

from app.services import llm_provider
from app.services.grounding import is_grounded, parse_llm_json
from app.services.claim_parser import parse_claim_text
from app.services.clinical_extractor import extract_clinical_evidence


class FakeLLM(llm_provider.LLMProvider):
    def __init__(self, response):
        self.response = response

    def complete(self, system_prompt, user_prompt, max_tokens=1600):
        return self.response


@pytest.fixture
def fake_llm(monkeypatch):
    def install(response):
        monkeypatch.setattr(llm_provider, "get_llm_provider", lambda: FakeLLM(response))
    return install


# --- grounding primitives -------------------------------------------------

def test_is_grounded_numbers_match_formatted_amounts():
    assert is_grounded(240000, "Claimed Amount: ₹2,40,000.00")
    assert not is_grounded(250000, "Claimed Amount: ₹2,40,000.00")


def test_is_grounded_strings_tolerate_whitespace_and_case():
    assert is_grounded("ABC Health  Insurance", "payer is abc health\ninsurance.")
    assert not is_grounded("Aetna", "payer is abc health insurance")


def test_is_grounded_rejects_booleans_and_empty():
    assert not is_grounded(True, "true")
    assert not is_grounded("", "anything")


def test_parse_llm_json_handles_fences_and_prose():
    assert parse_llm_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert parse_llm_json('Sure! Here you go: {"a": 2} Hope that helps.') == {"a": 2}
    assert parse_llm_json("not json") is None


# --- claim parser LLM fallback --------------------------------------------

UNLABELED_LETTER = (
    "Notice from Sahyog General regarding claim CLM-7781 for Meena Rao. "
    "Knee arthroscopy billed at ₹3,15,000.00 was rejected under code CASHLESS-DENIED on 2026-05-02."
)


def test_claim_fallback_accepts_only_grounded_llm_values(fake_llm):
    fake_llm('{"claimId": "CLM-7781", "payer": "Sahyog General", "procedure": "Knee arthroscopy", '
             '"denialCode": "CASHLESS-DENIED", "amount": 315000, "provider": "Dr. Invented Person"}')
    res = parse_claim_text(UNLABELED_LETTER)

    assert res["claimId"] == "CLM-7781"
    assert res["payer"] == "Sahyog General"
    assert res["amount"] == 315000.0
    assert res["fieldSources"]["payer"] == "llm"
    assert res["extractedByNLP"] is True
    # "Dr. Invented Person" appears nowhere in the document, so it's rejected.
    assert res["provider"] is None
    assert any(r["field"] == "provider" for r in res["rejectedLLMFields"])


def test_claim_fallback_never_overwrites_regex_values(fake_llm):
    fake_llm('{"claimId": "CLM-OTHER", "payer": "Sahyog General"}')
    res = parse_claim_text("Claim ID: CLM-1\nSahyog General rejected this claim.")
    assert res["claimId"] == "CLM-1"
    assert res["fieldSources"]["claimId"] == "regex"


def test_claim_fallback_survives_unparseable_llm_output(fake_llm):
    fake_llm("I'm sorry, I can't help with that.")
    res = parse_claim_text(UNLABELED_LETTER)
    # Nothing usable from the LLM, so the pattern heuristics fill the gap.
    assert res["claimId"] == "CLM-7781"
    assert res["fieldSources"]["claimId"] == "heuristic"
    assert res["rejectedLLMFields"] == []


def test_mock_provider_uses_heuristics():
    res = parse_claim_text("Meena Rao submitted claim CLM-UNFORMATTED for Rs. 2,40,000, rejected as med-nec.")
    assert res["claimId"] == "CLM-UNFORMATTED"
    assert res["amount"] == 240000.0
    assert res["denialCode"] == "MED-NEC"
    assert res["fieldSources"]["claimId"] == "heuristic"


def test_denial_date_is_extracted():
    res = parse_claim_text("Claim No: CLM-1\nInsurer: X\nProcedure: MRI\nRejection Code: MED-NEC\nRejection date: 08/09/2026")
    assert res["denialDate"] == "2026-09-08"  # day-first


# --- clinical extractor LLM fallback --------------------------------------

NOTES = """--- PAGE 1 ---
Patient reports low back pain radiating to the left leg since early spring, now about 10 weeks.
Completed 8 sessions of physiotherapy with little change.

--- PAGE 2 ---
Pain persists despite PT and ibuprofen; function remains limited.
Plan: order MRI lumbar spine to evaluate for nerve root compression.
"""


def test_clinical_fallback_derives_values_from_verified_quotes(fake_llm):
    fake_llm(
        '{"duration": "Patient reports low back pain radiating to the left leg since early spring, now about 10 weeks.",'
        ' "treatment_failed": "Pain persists despite PT and ibuprofen; function remains limited.",'
        ' "physician_recommendation": "Plan: order MRI lumbar spine to evaluate for nerve root compression."}'
    )
    ev = extract_clinical_evidence(NOTES)

    assert ev["duration"] == "10 weeks"
    assert ev["sources"]["duration"] == 1
    assert ev["treatment_failed"] is True
    assert ev["sources"]["treatment_failed"]["page"] == 2
    assert ev["physician_recommendation"].startswith("Plan: order MRI")
    assert set(ev["llmAssistedFields"]) >= {"duration", "treatment_failed", "physician_recommendation"}


def test_clinical_fallback_rejects_quotes_not_in_notes(fake_llm):
    fake_llm('{"duration": "Symptoms for 12 weeks.", "physician_recommendation": "Physician recommends surgery."}')
    ev = extract_clinical_evidence(NOTES)

    assert ev["duration"] is None
    assert ev["physician_recommendation"] is None
    rejected = {r["field"] for r in ev["rejectedLLMQuotes"]}
    assert {"duration", "physician_recommendation"} <= rejected


def test_clinical_fallback_rejects_quote_that_does_not_state_the_field(fake_llm):
    fake_llm('{"duration": "Completed 8 sessions of physiotherapy with little change."}')
    ev = extract_clinical_evidence(NOTES)
    assert ev["duration"] is None
    assert ev["rejectedLLMQuotes"][0]["reason"] == "quote does not state this field"


def test_inventing_llm_cannot_make_letter_parsing_worse(monkeypatch):
    """With a live but unhelpful LLM, the pattern heuristics must still fill
    the fields the LLM could not ground (regression: they used to be skipped)."""
    import json
    from app.services import llm_provider
    from app.services.claim_parser import parse_claim_text
    from evaluation import dataset_extended as X

    class Inventing(llm_provider.LLMProvider):
        def complete(self, system_prompt, user_prompt, max_tokens=800):
            return json.dumps({"claimId": "CLM-0000-000", "payer": "Imaginary Assurance Ltd.", "amount": "₹9,99,999"})

    prose = next(c for c in X.CLAIM_CASES if c["format"] == "prose")
    monkeypatch.setattr(llm_provider, "get_llm_provider", lambda: llm_provider.MockLLMProvider())
    baseline = parse_claim_text(prose["text"])
    monkeypatch.setattr(llm_provider, "get_llm_provider", lambda: Inventing())
    with_llm = parse_claim_text(prose["text"])

    for field in ("claimId", "amount", "denialCode", "payer"):
        assert with_llm[field] == baseline[field], field
    assert {r["field"] for r in with_llm["rejectedLLMFields"]} >= {"claimId"}
