"""
DocumentProcessor: extracts text from uploaded PDF/TXT files and normalizes
it into a single string with `--- PAGE N ---` markers so downstream
extractors (clinical_extractor, policy_indexer) can attribute every finding
back to a page number for citation purposes.

Scanned PDFs (pages with no usable text layer) and image uploads
(PNG/JPG/TIFF) are run through Tesseract OCR.
"""

import io
import os
import re
import logging
from typing import Optional

logger = logging.getLogger("claimassist.docproc")


class DocumentProcessingError(Exception):
    pass


IMAGE_EXTENSIONS = (".png", ".jpg", ".jpeg", ".tif", ".tiff")

# A page with fewer extractable characters than this is treated as scanned:
# many scanned PDFs carry a stray header/footer text layer but no body text.
MIN_TEXT_CHARS_PER_PAGE = 40


def ocr_available() -> bool:
    """True if pytesseract and the Tesseract binary are both installed."""
    try:
        import pytesseract
        pytesseract.get_tesseract_version()
        return True
    except Exception:
        return False


def _ocr_image(img) -> str:
    import pytesseract
    return pytesseract.image_to_string(img).strip()


def _perform_ocr_on_page(page) -> str:
    """Render a PDF page at 300 DPI and OCR it. Returns "" if OCR is unavailable."""
    try:
        from PIL import Image

        pix = page.get_pixmap(dpi=300)
        img = Image.open(io.BytesIO(pix.tobytes("png")))
        return _ocr_image(img)
    except Exception as err:
        logger.warning("OCR processing skipped or unavailable: %s", err)
        return ""


def extract_text_from_image(file_path: str) -> str:
    """OCR a scanned image (PNG/JPG/TIFF). Multi-frame TIFFs become multiple pages."""
    if not os.path.exists(file_path):
        raise DocumentProcessingError(f"File not found: {file_path}")
    if not ocr_available():
        raise DocumentProcessingError(
            "Image uploads need OCR, but Tesseract is not installed on the AI service."
        )
    try:
        from PIL import Image, ImageSequence
        img = Image.open(file_path)
        frames = [frame.convert("RGB") for frame in ImageSequence.Iterator(img)]
    except Exception as exc:
        raise DocumentProcessingError(f"Failed to open image: {exc}") from exc

    pages_text = [f"--- PAGE {i} ---\n{_ocr_image(frame)}" for i, frame in enumerate(frames, start=1)]
    full_text = "\n\n".join(pages_text)
    if not re.sub(r"---\s*PAGE\s*\d+\s*---", "", full_text).strip():
        raise DocumentProcessingError("OCR found no readable text in the image.")
    return full_text


def extract_text_from_pdf(file_path: str) -> str:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        raise DocumentProcessingError(
            "PyMuPDF (fitz) is not installed. Run `pip install pymupdf`."
        ) from exc

    if not os.path.exists(file_path):
        raise DocumentProcessingError(f"File not found: {file_path}")

    try:
        doc = fitz.open(file_path)
    except Exception as exc:
        raise DocumentProcessingError(f"Failed to open PDF: {exc}") from exc

    if doc.page_count == 0:
        raise DocumentProcessingError("PDF contains no pages (empty document).")

    pages_text = []
    for i, page in enumerate(doc, start=1):
        text = page.get_text("text").strip()

        # Scanned page: no text layer, or only a stray header/footer.
        if len(text) < MIN_TEXT_CHARS_PER_PAGE:
            logger.info("Page %d has little or no text layer (%d chars), running OCR...", i, len(text))
            ocr_text = _perform_ocr_on_page(page)
            if len(ocr_text) > len(text):
                text = ocr_text

        pages_text.append(f"--- PAGE {i} ---\n{text}")
    doc.close()

    full_text = "\n\n".join(pages_text)
    if not re.sub(r"---\s*PAGE\s*\d+\s*---", "", full_text).strip():
        raise DocumentProcessingError(
            "Text extraction produced no content. The PDF may be scanned/image-only "
            "and Tesseract OCR is not installed on the system."
        )
    return full_text


def extract_text_from_txt(file_path: str) -> str:
    if not os.path.exists(file_path):
        raise DocumentProcessingError(f"File not found: {file_path}")
    with open(file_path, "r", encoding="utf-8", errors="replace") as f:
        content = f.read()
    if not content.strip():
        raise DocumentProcessingError("Text file is empty.")
    return content


def extract_text(file_path: str, content_type: Optional[str] = None) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    if ext == ".pdf" or content_type == "application/pdf":
        return extract_text_from_pdf(file_path)
    if ext in (".txt", ".md") or (content_type and content_type.startswith("text/")):
        return extract_text_from_txt(file_path)
    if ext in IMAGE_EXTENSIONS or (content_type and content_type.startswith("image/")):
        return extract_text_from_image(file_path)
    raise DocumentProcessingError(f"Unsupported file type: {ext or content_type}")
