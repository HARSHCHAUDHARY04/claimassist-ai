"""Hybrid retrieval and the offline (keyword-only) fallback."""
import numpy as np
import pytest

import app.rag.policy_indexer as pi
import app.rag.rag_engine as rag
import app.rag.vector_store as vs
from app.rag.keyword import BM25, tokenize

POLICY = """--- PAGE 1 ---
SECTION 1 — PURPOSE
This guideline describes when cervical spine surgery is covered for insured persons.
--- PAGE 2 ---
3.1 Duration of Symptoms
Neck pain or radicular symptoms must have persisted for at least six (6) weeks before admission.
3.2 Conservative Care
The insured person must have completed physiotherapy of at least four weeks and a trial of NSAIDs.
3.3 Response to Treatment
Records must show that conservative treatment failed to produce meaningful improvement.
"""


class FakeEmbedder:
    """Deterministic bag-of-words embedder (no model download)."""
    def encode(self, texts, normalize_embeddings=True):
        vecs = np.zeros((len(texts), 64), dtype="float32")
        for i, t in enumerate(texts):
            for tok in tokenize(t):
                vecs[i, hash(tok) % 64] += 1.0
        norms = np.linalg.norm(vecs, axis=1, keepdims=True)
        norms[norms == 0] = 1
        return vecs / norms


@pytest.fixture
def isolated_store(tmp_path, monkeypatch):
    monkeypatch.setenv("VECTOR_INDEX_DIR", str(tmp_path))
    monkeypatch.setattr(vs, "_vector_store", None)
    monkeypatch.setattr(vs, "BACKEND", "faiss")
    monkeypatch.setattr(pi, "_model", None)
    monkeypatch.setattr(pi, "_model_error", None)
    monkeypatch.setattr(pi, "_model_failed_at", 0.0)
    yield tmp_path


def test_tokenizer_stems_and_drops_stopwords():
    assert tokenize("The weeks of physiotherapy") == ["week", "physiotherapy"]


def test_bm25_prefers_exact_policy_terms():
    docs = ["trial of NSAIDs and physiotherapy", "duration of symptoms six weeks", "purpose of the guideline"]
    scores = BM25(docs).normalized_scores("Do NSAIDs count?")
    assert scores.index(max(scores)) == 0 and max(scores) == 1.0


def test_fuse_scores_weights_dense_and_keyword():
    assert rag.fuse_scores([1.0, 0.0], [0.0, 1.0], weight=0.6) == pytest.approx([0.6, 0.4])
    assert rag.fuse_scores([-0.5], [0.5], weight=0.6) == pytest.approx([0.2])  # negative cosine clipped


def test_offline_fallback_indexes_and_retrieves_with_keywords(isolated_store, monkeypatch):
    def no_model():
        raise OSError("model host unreachable")
    monkeypatch.setattr(pi, "get_embedding_model", no_model)

    result = pi.index_policy("POL-OFFLINE", "Kaveri", "Kaveri Cervical", POLICY)
    assert result["indexed"] and result["retrieval"] == "keyword"
    assert pi.retriever_status()["fallbackActive"] is True

    hits = rag.retrieve_policy_sections("POL-OFFLINE", "How many weeks must neck pain last?", 2)
    assert hits[0]["section"].startswith("Section 3.1")
    assert hits[0]["retrieval"] == "keyword" and hits[0]["denseScore"] is None


def test_hybrid_retrieval_uses_both_signals(isolated_store, monkeypatch):
    monkeypatch.setattr(pi, "get_embedding_model", lambda: FakeEmbedder())
    monkeypatch.setattr(rag, "RETRIEVAL_MODE", "hybrid")
    result = pi.index_policy("POL-HYBRID", "Kaveri", "Kaveri Cervical", POLICY)
    assert result["retrieval"] == "hybrid"

    hits = rag.retrieve_policy_sections("POL-HYBRID", "trial of NSAIDs physiotherapy", 3)
    top = hits[0]
    assert top["section"].startswith("Section 3.2")
    assert top["retrieval"] == "hybrid" and top["denseScore"] is not None
    assert top["relevance"] == pytest.approx(0.6 * max(top["denseScore"], 0) + 0.4 * top["keywordScore"], abs=1e-3)


def test_policy_indexed_offline_still_works_after_model_returns(isolated_store, monkeypatch):
    monkeypatch.setattr(pi, "get_embedding_model", lambda: (_ for _ in ()).throw(OSError("offline")))
    pi.index_policy("POL-LATER", "Kaveri", "Kaveri Cervical", POLICY)
    # Model becomes available later: the keyword-only policy keeps working (no vectors yet).
    monkeypatch.setattr(pi, "_model_error", None)
    monkeypatch.setattr(pi, "get_embedding_model", lambda: FakeEmbedder())
    hits = rag.retrieve_policy_sections("POL-LATER", "conservative treatment failed", 1)
    assert hits[0]["section"].startswith("Section 3.3") and hits[0]["retrieval"] == "keyword"


def test_unindexed_policy_raises(isolated_store):
    with pytest.raises(rag.PolicyNotIndexedError):
        rag.retrieve_policy_sections("POL-MISSING", "anything", 3)
