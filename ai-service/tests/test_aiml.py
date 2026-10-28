import pytest
from app.services.claim_parser import parse_claim_text
from app.services.document_processor import extract_text_from_txt

def test_parse_claim_text_regex():
    sample_text = """
    Claim No: CLM-TEST-100
    Insurer: Bharat Suraksha Demo
    Procedure: Lumbar Microdiscectomy
    Rejection Code: MED-NEC
    Claimed Amount: ₹1,50,000.00
    Patient Name: Jane Doe
    """
    res = parse_claim_text(sample_text)
    assert res["claimId"] == "CLM-TEST-100"
    assert res["payer"] == "Bharat Suraksha Demo"
    assert res["denialCode"] == "MED-NEC"
    assert res["amount"] == 150000.0
    assert res["extractionConfidence"] > 0.4

def test_parse_claim_text_unformatted_nlp_fallback():
    # Text without standard key: value labels -> triggers LLM NLP pass
    unformatted = "Meena Rao submitted claim CLM-UNFORMATTED for ₹2,40,000 with Sahyog General regarding spine surgery, rejected as SI-EXHAUSTED."
    res = parse_claim_text(unformatted)
    assert res["claimId"] is not None or res["amount"] is not None or res["extractedByNLP"] is True

def test_extract_text_from_txt(tmp_path):
    p = tmp_path / "sample.txt"
    p.write_text("--- PAGE 1 ---\nTest document content")
    text = extract_text_from_txt(str(p))
    assert "Test document content" in text
