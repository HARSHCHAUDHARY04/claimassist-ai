"""
PolicyIndexer: splits a policy document into meaningful chunks (respecting
section boundaries and page markers), embeds each chunk with fastembed
(ONNX runtime, no PyTorch — chosen to fit low-memory free-tier hosting),
and hands them off to the configured VectorStore backend (local FAISS by
default, or Qdrant Cloud — see vector_store.py) along with metadata (payer,
policy name, page number, section, chunk text) so the RAG engine can later
return citation-ready results.
"""

import os
import re
import time
import logging
from typing import List, Dict, Any

from app.rag.vector_store import get_vector_store

logger = logging.getLogger("claimassist.indexer")

def normalize_model_name(name: str) -> str:
    """fastembed only knows the fully-qualified HF id. Accept the common short
    form ("all-MiniLM-L6-v2") too, so a config typo can't break indexing."""
    name = (name or "").strip() or "sentence-transformers/all-MiniLM-L6-v2"
    return name if "/" in name else f"sentence-transformers/{name}"


EMBEDDING_MODEL_NAME = normalize_model_name(os.getenv("EMBEDDING_MODEL", ""))
# Optional: a local folder holding model.onnx + tokenizer.json (e.g. a vendored
# all-MiniLM-L6-v2 export). Lets the service run fully offline with real
# embeddings — no model download at start-up.
EMBEDDING_MODEL_PATH = os.getenv("EMBEDDING_MODEL_PATH", "").strip()
MODEL_RETRY_SECONDS = 600

_model = None
_model_error = None
_model_failed_at = 0.0


class _FastEmbedWrapper:
    """Adapts fastembed's TextEmbedding to the .encode(texts, normalize_embeddings=) shape the rest of the app expects."""

    def __init__(self, model_name: str):
        from fastembed import TextEmbedding
        self._model = TextEmbedding(model_name=model_name)

    def encode(self, texts, normalize_embeddings: bool = True):
        import numpy as np
        vectors = np.array(list(self._model.embed(texts)), dtype="float32")
        if normalize_embeddings:
            norms = np.linalg.norm(vectors, axis=1, keepdims=True)
            norms[norms == 0] = 1
            vectors = vectors / norms
        return vectors


class _LocalOnnxEmbedder:
    """Sentence-transformers style embedder from a local ONNX export
    (mean pooling over the attention mask, then L2 normalisation — the same
    recipe all-MiniLM-L6-v2 was trained with)."""

    def __init__(self, folder: str, max_length: int = 256):
        import onnxruntime as ort
        from tokenizers import Tokenizer

        model_file = os.path.join(folder, "model.onnx")
        if not os.path.exists(model_file):
            model_file = os.path.join(folder, "onnx", "model.onnx")
        self.session = ort.InferenceSession(model_file, providers=["CPUExecutionProvider"])
        self.input_names = {i.name for i in self.session.get_inputs()}
        self.tokenizer = Tokenizer.from_file(os.path.join(folder, "tokenizer.json"))
        self.tokenizer.enable_truncation(max_length=max_length)
        self.tokenizer.enable_padding()

    def encode(self, texts, normalize_embeddings: bool = True, batch_size: int = 32):
        import numpy as np
        out = []
        texts = list(texts)
        for start in range(0, len(texts), batch_size):
            enc = self.tokenizer.encode_batch(texts[start:start + batch_size])
            ids = np.array([e.ids for e in enc], dtype="int64")
            mask = np.array([e.attention_mask for e in enc], dtype="int64")
            feeds = {"input_ids": ids, "attention_mask": mask}
            if "token_type_ids" in self.input_names:
                feeds["token_type_ids"] = np.zeros_like(ids)
            hidden = self.session.run(None, feeds)[0]
            m = mask[..., None].astype("float32")
            pooled = (hidden * m).sum(axis=1) / np.clip(m.sum(axis=1), 1e-9, None)
            out.append(pooled.astype("float32"))
        vectors = np.vstack(out) if out else np.zeros((0, 384), dtype="float32")
        if normalize_embeddings:
            norms = np.linalg.norm(vectors, axis=1, keepdims=True)
            norms[norms == 0] = 1
            vectors = vectors / norms
        return vectors


def get_embedding_model():
    """Returns the embedding model, loading it on first use. Raises if it cannot be loaded."""
    global _model
    if _model is None:
        if EMBEDDING_MODEL_PATH:
            logger.info("Loading local ONNX embedding model from %s", EMBEDDING_MODEL_PATH)
            _model = _LocalOnnxEmbedder(EMBEDDING_MODEL_PATH)
        else:
            logger.info("Loading embedding model %s", EMBEDDING_MODEL_NAME)
            _model = _FastEmbedWrapper(EMBEDDING_MODEL_NAME)
    return _model


def try_get_embedding_model():
    """Like get_embedding_model, but returns None (and remembers the failure for a
    while) when the model can't be loaded — callers then fall back to keyword search."""
    global _model_error, _model_failed_at
    if _model is not None:
        return _model
    if _model_error and time.time() - _model_failed_at < MODEL_RETRY_SECONDS:
        return None
    try:
        model = get_embedding_model()
        _model_error = None
        return model
    except Exception as exc:  # network blocked, model host down, missing files...
        _model_error = f"{type(exc).__name__}: {exc}"[:300]
        _model_failed_at = time.time()
        logger.warning("Embedding model unavailable — using keyword (BM25) retrieval. %s", _model_error)
        return None


def retriever_status() -> Dict[str, Any]:
    from app.rag.rag_engine import RETRIEVAL_MODE
    return {
        "mode": RETRIEVAL_MODE,
        "embeddingModel": EMBEDDING_MODEL_PATH or EMBEDDING_MODEL_NAME,
        "embeddingsLoaded": _model is not None,
        "fallbackActive": _model is None and _model_error is not None,
        "lastError": _model_error,
    }


SECTION_HEADER_PATTERN = re.compile(r"^SECTION\s+(\d+(?:\.\d+)?)\s*[—\-–]?\s*(.*)$", re.IGNORECASE)
SUBSECTION_HEADER_PATTERN = re.compile(r"^(\d+\.\d+)\s+(.+)$")
PAGE_MARKER_PATTERN = re.compile(r"---\s*PAGE\s*(\d+)\s*---", re.IGNORECASE)


def chunk_policy_text(text: str, max_chunk_chars: int = 900) -> List[Dict[str, Any]]:
    """
    Splits policy text into chunks. Each chunk tracks the page it came from
    (via PAGE markers) and the section/subsection heading it falls under, so
    later citations can say e.g. "Section 4.2, Page 7".
    """
    lines = text.splitlines()
    chunks: List[Dict[str, Any]] = []

    current_page = 1
    current_section = "General"
    buffer: List[str] = []
    buffer_start_page = current_page
    buffer_section = current_section

    def flush():
        nonlocal buffer
        content = "\n".join(buffer).strip()
        if content:
            chunks.append({
                "text": content,
                "page": buffer_start_page,
                "section": buffer_section,
            })
        buffer = []

    for line in lines:
        page_match = PAGE_MARKER_PATTERN.match(line.strip())
        if page_match:
            current_page = int(page_match.group(1))
            continue

        section_match = SECTION_HEADER_PATTERN.match(line.strip())
        subsection_match = SUBSECTION_HEADER_PATTERN.match(line.strip())
        if section_match or subsection_match:
            flush()
            if section_match:
                current_section = f"Section {section_match.group(1)} — {section_match.group(2)}".strip(" —")
            else:
                current_section = f"Section {subsection_match.group(1)} — {subsection_match.group(2)}".strip(" —")
            buffer_start_page = current_page
            buffer_section = current_section
            continue

        buffer.append(line)
        if sum(len(l) for l in buffer) > max_chunk_chars:
            flush()
            buffer_start_page = current_page
            buffer_section = current_section

    flush()
    # Drop near-empty boilerplate chunks
    return [c for c in chunks if len(c["text"]) > 20]


def index_policy(policy_id: str, payer: str, policy_name: str, text: str) -> Dict[str, Any]:
    import numpy as np

    chunks = chunk_policy_text(text)
    if not chunks:
        raise ValueError("No indexable content found in policy document.")

    embeddings = None
    model = try_get_embedding_model()
    if model is not None:
        embeddings = np.array(model.encode([c["text"] for c in chunks], normalize_embeddings=True), dtype="float32")

    store = get_vector_store()
    chunk_count = store.upsert_chunks(policy_id, payer, policy_name, chunks, embeddings)

    mode = "hybrid" if embeddings is not None else "keyword"
    logger.info("Indexed policy %s (%d chunks, %s retrieval)", policy_id, chunk_count, mode)
    return {"policyId": policy_id, "chunkCount": chunk_count, "indexed": True, "retrieval": mode}
