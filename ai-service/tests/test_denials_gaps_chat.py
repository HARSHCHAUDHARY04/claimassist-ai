import pytest

from app.data.denial_codes import DENIAL_CODES, get_denial_info, normalize_code
from app.services import claim_chat, llm_provider
from app.services.gap_advisor import advise_gaps
from app.services.scoring import compute_appealability_score
from app.generation.appeal_generator import build_appeal_draft


# --- rejection reasons -----------------------------------------------------

@pytest.mark.parametrize("raw", ["MED-NEC", "med nec", "Med_Nec", " med--nec "])
def test_normalize_code_variants(raw):
    assert normalize_code(raw) == "MED-NEC"


def test_every_code_has_complete_guidance():
    assert len(DENIAL_CODES) >= 20
    for code, info in DENIAL_CODES.items():
        assert info["resolution"] in ("appeal", "corrected_claim", "not_appealable"), code
        assert 0 <= info["appealPrior"] <= 1, code
        assert info["recommendedAction"], code
        if info["resolution"] != "not_appealable":
            assert info["requiredDocuments"] and info["appealStrategy"], code


def test_unknown_code_is_flagged():
    info = get_denial_info("XX-999")
    assert info["known"] is False
    assert info["category"].startswith("Unknown")


def test_appeal_letter_includes_denial_strategy():
    draft = build_appeal_draft(
        claim={"claimId": "C1", "payer": "P"},
        denial_info=get_denial_info("CASHLESS-DENIED"),
        policy_sections=[],
        matched_requirements=[],
        appealability=compute_appealability_score([], 0.5, True),
    )
    content = draft["content"]
    assert "BASIS FOR APPEAL" in content
    assert "pre-authorisation stage" in content
    assert "Grievance Redressal Officer" in content
    assert "Insurance Ombudsman" in content


# --- gap advisor -----------------------------------------------------------

def _req(rid, label, status, confidence):
    return {"requirementId": rid, "requirement": f"{label} requirement", "label": label,
            "status": status, "confidence": confidence, "section": "S", "page": 1}


def test_gap_advisor_projects_higher_scores_for_each_gap():
    matched = [
        _req("REQ-1", "symptom_duration", "MATCH", 98),
        _req("REQ-2", "treatment_failure", "PARTIAL", 45),
        _req("REQ-3", "physician_documentation", "NOT_FOUND", 0),
    ]
    evidence = {"duration": "8 weeks", "conservative_treatment": ["physical therapy"], "extractionCompleteness": 0.6}
    result = advise_gaps(matched, evidence, True, get_denial_info("MED-NEC"))

    assert [g["requirementId"] for g in result["gaps"]] and len(result["gaps"]) == 2
    for gap in result["gaps"]:
        assert gap["scoreIfResolved"] > result["baselineScore"]
        assert gap["recommendedDocuments"]
    deltas = [g["scoreDelta"] for g in result["gaps"]]
    assert deltas == sorted(deltas, reverse=True)
    assert result["scoreIfAllResolved"] >= max(g["scoreIfResolved"] for g in result["gaps"])
    assert result["denialDocuments"]


def test_gap_advisor_infers_missing_labels_and_handles_no_gaps():
    matched = [{"requirementId": "REQ-1", "requirement": "Symptoms must have persisted for at least 6 weeks.",
                "status": "MATCH", "confidence": 98, "section": "S", "page": 1}]
    result = advise_gaps(matched, {"extractionCompleteness": 1.0}, True)
    assert result["gaps"] == []
    assert result["scoreIfAllResolved"] == result["baselineScore"]


# --- claim chat ------------------------------------------------------------

CHUNKS = [
    {"policyName": "MRI Policy", "section": "Section 3.1", "page": 2, "relevance": 0.81,
     "text": "Advanced imaging is covered when symptoms have persisted for at least six weeks. "
             "The member must have completed conservative treatment including physical therapy."},
    {"policyName": "MRI Policy", "section": "Section 5", "page": 4, "relevance": 0.4,
     "text": "Claims may be appealed within 180 days of the determination date."},
]


@pytest.fixture
def chunks(monkeypatch):
    monkeypatch.setattr(claim_chat, "retrieve_policy_sections", lambda pid, q, k: [dict(c) for c in CHUNKS])


def test_extractive_chat_cites_policy_sentences(chunks):
    res = claim_chat.answer_question("POL-1", "Is physical therapy required before an MRI?", {"claimId": "C1"})
    assert res["mode"] == "extractive"
    assert res["grounded"] is True
    assert "[S1]" in res["answer"]
    assert res["citations"][0]["section"] == "Section 3.1"


def test_extractive_chat_answers_why_rejected_from_claim(chunks):
    claim = {"claimId": "C1", "denialCode": "MED-NEC", "denialReason": "Surgery not medically necessary."}
    res = claim_chat.answer_question("POL-1", "Why was this claim rejected?", claim)
    assert res["grounded"] is True
    assert "MED-NEC" in res["answer"]
    assert res["citations"][0]["kind"] == "claim"


def test_extractive_chat_admits_when_nothing_matches(chunks):
    res = claim_chat.answer_question("POL-1", "zebra quantum banana?", {})
    assert res["grounded"] is False
    assert res["citations"] == []


def test_llm_chat_strips_fabricated_citations(chunks, monkeypatch):
    class FakeLLM(llm_provider.LLMProvider):
        def complete(self, system_prompt, user_prompt, max_tokens=1600):
            assert "[S1]" in user_prompt
            return "Six weeks of symptoms are required [S1]. Also see the appendix [S9]."

    monkeypatch.setattr(claim_chat, "get_llm_provider", lambda: FakeLLM())
    res = claim_chat.answer_question("POL-1", "How long must symptoms last?", {})
    assert res["mode"] == "llm"
    assert "[S9]" not in res["answer"]
    assert [c["id"] for c in res["citations"]] == ["S1"]


def test_chat_rejects_empty_question(chunks):
    with pytest.raises(ValueError):
        claim_chat.answer_question("POL-1", "   ", {})
