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
    assert is_grounded(2400, "Billed Amount: $2,400.00")
    assert not is_grounded(2500, "Billed Amount: $2,400.00")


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

UNLABELED_EOB = (
    "Notice from Summit Mutual regarding claim CLM-7781 for Jane Roe. "
    "Knee arthroscopy billed at $3,150.00 was denied under code CO-197 on 2026-05-02."
)


def test_claim_fallback_accepts_only_grounded_llm_values(fake_llm):
    fake_llm('{"claimId": "CLM-7781", "payer": "Summit Mutual", "procedure": "Knee arthroscopy", '
             '"denialCode": "CO-197", "amount": 3150, "provider": "Dr. Invented Person"}')
    res = parse_claim_text(UNLABELED_EOB)

    assert res["claimId"] == "CLM-7781"
    assert res["payer"] == "Summit Mutual"
    assert res["amount"] == 3150.0
    assert res["fieldSources"]["payer"] == "llm"
    assert res["extractedByNLP"] is True
    # "Dr. Invented Person" appears nowhere in the document, so it's rejected.
    assert res["provider"] is None
    assert any(r["field"] == "provider" for r in res["rejectedLLMFields"])


def test_claim_fallback_never_overwrites_regex_values(fake_llm):
    fake_llm('{"claimId": "CLM-OTHER", "payer": "Summit Mutual"}')
    res = parse_claim_text("Claim ID: CLM-1\nSummit Mutual denied this claim.")
    assert res["claimId"] == "CLM-1"
    assert res["fieldSources"]["claimId"] == "regex"


def test_claim_fallback_survives_unparseable_llm_output(fake_llm):
    fake_llm("I'm sorry, I can't help with that.")
    res = parse_claim_text(UNLABELED_EOB)
    assert res["claimId"] is None
    assert res["rejectedLLMFields"] == []


def test_mock_provider_uses_heuristics():
    res = parse_claim_text("Jane Doe submitted claim CLM-UNFORMATTED for $2,400 denied under code co 50.")
    assert res["claimId"] == "CLM-UNFORMATTED"
    assert res["denialCode"] == "CO-50"
    assert res["fieldSources"]["claimId"] == "heuristic"


def test_denial_date_is_extracted():
    res = parse_claim_text("Claim ID: CLM-1\nPayer: X\nProcedure: MRI\nDenial Code: CO-50\nDetermination date: 2026-08-08")
    assert res["denialDate"] == "2026-08-08"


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
