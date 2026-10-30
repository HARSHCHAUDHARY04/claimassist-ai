from app.extraction.requirement_extractor import extract_requirements


def _chunk(text, section="Section 1"):
    return {"text": text, "section": section, "page": 1, "policyName": "Test Policy"}


def test_skips_sentences_describing_the_guideline_itself():
    chunks = [
        _chunk(
            "This guideline defines the medical necessity criteria that must be documented "
            "in the hospital records for an in-patient claim.",
            "Section 1 — PURPOSE",
        ),
        _chunk("Symptoms must have persisted for at least six (6) weeks prior to admission.", "Section 4.2"),
    ]
    reqs = extract_requirements(chunks)
    assert len(reqs) == 1
    assert reqs[0]["label"] == "symptom_duration"
    assert reqs[0]["requirementId"] == "REQ-1"


def test_keeps_requirements_and_dedupes():
    text = "The treating physician must document the clinical rationale for surgery."
    reqs = extract_requirements([_chunk(text), _chunk(text)])
    assert len(reqs) == 1
    assert reqs[0]["label"] == "physician_documentation"
