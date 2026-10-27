FROM python:3.10-slim

WORKDIR /app

# Install compilation tools (required for faiss-cpu or matching libs on slim images)
# and Tesseract for OCR of scanned PDFs / image uploads.
RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    tesseract-ocr \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

RUN pip install --no-cache-dir -r requirements.txt

# Keep the model cache inside /app so the non-root user can read it.
ENV FASTEMBED_CACHE_PATH=/app/.fastembed_cache

# Pre-download and bake in the embedding model so it's not fetched at
# runtime — keeps cold starts fast and avoids a network dependency after
# every restart (Render free tier spins the service down when idle).
RUN python -c "from fastembed import TextEmbedding; TextEmbedding(model_name='sentence-transformers/all-MiniLM-L6-v2')"

COPY . .

# Run as an unprivileged user.
RUN useradd --create-home appuser && mkdir -p /app/storage && chown -R appuser /app
USER appuser

EXPOSE 8000

# python:slim has no curl, so probe /health with the stdlib.
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4)" || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
