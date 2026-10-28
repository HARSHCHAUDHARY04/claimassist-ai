import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services import document_processor


client = TestClient(app)


def test_image_upload_without_tesseract_gives_clear_error(tmp_path, monkeypatch):
    from PIL import Image
    path = tmp_path / "scan.png"
    Image.new("RGB", (20, 20), "white").save(path)
    monkeypatch.setattr(document_processor, "ocr_available", lambda: False)

    with pytest.raises(document_processor.DocumentProcessingError, match="Tesseract"):
        document_processor.extract_text(str(path))


def test_image_upload_is_ocrd_page_by_page(tmp_path, monkeypatch):
    from PIL import Image
    path = tmp_path / "scan.png"
    Image.new("RGB", (20, 20), "white").save(path)
    monkeypatch.setattr(document_processor, "ocr_available", lambda: True)
    monkeypatch.setattr(document_processor, "_ocr_image", lambda img: "Claim ID: CLM-OCR-1")

    text = document_processor.extract_text(str(path))
    assert text.startswith("--- PAGE 1 ---")
    assert "CLM-OCR-1" in text


def test_scanned_pdf_page_falls_back_to_ocr(tmp_path, monkeypatch):
    import fitz
    path = tmp_path / "scan.pdf"
    doc = fitz.open()
    page = doc.new_page()
    page.insert_text((72, 72), "p1")  # a stray footer-sized text layer
    doc.save(path)
    doc.close()
    monkeypatch.setattr(document_processor, "_perform_ocr_on_page", lambda page: "Rejection Code: MED-NEC from OCR")

    text = document_processor.extract_text(str(path))
    assert "MED-NEC from OCR" in text


def test_parse_claims_batch_csv(tmp_path):
    path = tmp_path / "batch.csv"
    path.write_text(
        "Claim No,Insurer,Procedure,Rejection Code,Amount,Rejection Date\n"
        "CLM-B1,Acme,Microdiscectomy,MED-NEC,\"₹1,20,000\",01/08/2026\n"
        "CLM-B2,Acme,Appendectomy,SI-EXHAUSTED,30000,\n"
        ",Acme,X-ray,,500,\n"
    )
    res = client.post("/ai/parse-claims-batch", json={"filePath": str(path), "fileType": "csv"})
    assert res.status_code == 200
    rows = res.json()["data"]
    assert [r["row"] for r in rows] == [1, 2, 3]
    assert rows[0]["amount"] == 120000.0
    assert rows[0]["denialDate"] == "2026-08-01"
    assert rows[0]["denialInfo"]["appealPrior"] > rows[1]["denialInfo"]["appealPrior"]
    assert rows[1]["denialDate"] is None
    assert rows[2]["claimId"] is None and rows[2]["denialInfo"] is None


def test_parse_claims_batch_rejects_empty_file(tmp_path):
    path = tmp_path / "empty.csv"
    path.write_text("Claim ID,Payer\n")
    res = client.post("/ai/parse-claims-batch", json={"filePath": str(path)})
    assert res.status_code == 422


def test_health_reports_ocr_status():
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert isinstance(body["ocr"], bool)
