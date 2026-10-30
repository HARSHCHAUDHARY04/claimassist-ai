import pytest
from app.services.claim_parser import parse_claim_text, parse_claim_json, parse_claim_csv_row


def test_parse_claim_text_complete():
    sample_text = """
    CLAIM NO: CLM-98765
    PATIENT ID: PAT-4321
    PATIENT NAME: Meena Rao
    INSURER: Navjeevan Health Insurance Co. Ltd.
    PROCEDURE: Lumbar Microdiscectomy
    PROCEDURE CODE: PKG SPN-0412
    DIAGNOSIS CODE: M54.5
    REJECTION CODE: MED-NEC
    REASON FOR REJECTION: Not medically necessary without conservative therapy
    AMOUNT: ₹2,45,000.00
    DATE OF ADMISSION: 15/03/2026
    HOSPITAL: Lotus Care Hospital, Jaipur
    REMARKS: Claim rejected based on admissibility guideline 4.02.
    """
    result = parse_claim_text(sample_text)

    assert result["claimId"] == "CLM-98765"
    assert result["patientId"] == "PAT-4321"
    assert result["patientName"] == "Meena Rao"
    assert result["payer"] == "Navjeevan Health Insurance Co. Ltd."
    assert result["procedure"] == "Lumbar Microdiscectomy"
    assert result["procedureCode"] == "PKG SPN-0412"
    assert result["diagnosisCode"] == "M54.5"
    assert result["denialCode"] == "MED-NEC"
    assert result["denialReason"] == "Not medically necessary without conservative therapy"
    assert result["amount"] == 245000.0
    assert result["dateOfService"] == "2026-03-15"
    assert result["provider"] == "Lotus Care Hospital, Jaipur"
    assert result["eobExplanation"] == "Claim rejected based on admissibility guideline 4.02."
    assert result["extractionConfidence"] >= 0.8


def test_parse_claim_json():
    payload = {
        "claimId": "CLM-JSON-1",
        "payer": "Sahyog General Insurance Ltd.",
        "procedure": "Knee Arthroscopy",
        "amount": "₹4,20,000",
        "denialCode": "CASHLESS-DENIED",
        "dateOfService": "02/07/2026",
    }
    result = parse_claim_json(payload)
    assert result["claimId"] == "CLM-JSON-1"
    assert result["payer"] == "Sahyog General Insurance Ltd."
    assert result["procedure"] == "Knee Arthroscopy"
    assert result["amount"] == 420000.0
    assert result["dateOfService"] == "2026-07-02"


def test_parse_claim_csv_row():
    row = {
        "Claim No": "CLM-CSV-100",
        "Insurer": "Bharat Suraksha Health Insurance Ltd.",
        "Procedure": "Coronary Angioplasty",
        "Amount": "Rs. 1,85,050.50",
        "Rejection Code": "PED-NONDISCLOSURE",
        "Date of Admission": "10-08-2026",
    }
    result = parse_claim_csv_row(row)
    assert result["claimId"] == "CLM-CSV-100"
    assert result["payer"] == "Bharat Suraksha Health Insurance Ltd."
    assert result["procedure"] == "Coronary Angioplasty"
    assert result["amount"] == 185050.50
    assert result["denialCode"] == "PED-NONDISCLOSURE"
    assert result["dateOfService"] == "2026-08-10"


@pytest.mark.parametrize("raw,expected", [
    ("2026-08-05", "2026-08-05"),
    ("05/08/2026", "2026-08-05"),   # day-first
    ("5-8-26", "2026-08-05"),
    ("31/02/2026", "31/02/2026"),   # impossible date: unchanged
    ("13/13/2026", "13/13/2026"),   # not a date: unchanged
])
def test_normalize_date_is_day_first(raw, expected):
    from app.services.claim_parser import normalize_date
    assert normalize_date(raw) == expected


def test_format_inr_uses_lakh_grouping():
    from app.utils.currency import format_inr
    assert format_inr(245000) == "₹2,45,000.00"
    assert format_inr(12345678, 0) == "₹1,23,45,678"
    assert format_inr(None) == "N/A"


def test_quoted_remarks_stop_at_closing_quote():
    # PDF text extraction has no blank lines, so the footer follows directly.
    text = (
        "Claim No: CLM-2026-004\nRejection Code: MED-NEC\nProcedure: ACDF\nInsurer: Kaveri Health\n"
        'Remarks:\n"Records do not establish\nmedical necessity."\nRejection date: 26/09/2026\n'
        "You may write to our Grievance Redressal Officer."
    )
    result = parse_claim_text(text)
    assert result["eobExplanation"] == "Records do not establish\nmedical necessity."
    assert result["denialDate"] == "2026-09-26"
