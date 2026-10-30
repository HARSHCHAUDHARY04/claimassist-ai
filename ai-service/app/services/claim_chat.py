"""
ClaimChat: question answering over a claim's indexed policy and its
analysis results, with every statement cited.

Context given to the model is limited to (a) policy chunks retrieved for the
question and (b) the claim's own requirement-matching results. Each piece of
context gets a source ID ([S1], [S2], ...). The model must cite source IDs,
and any ID it cites that wasn't provided is stripped before the answer is
returned.

With the mock provider (no API key), the answer is extractive: the policy
sentences that best overlap the question, each with its citation. Nothing is
generated, so the mock can't hallucinate either.
"""

import re
from typing import Any, Dict, List, Optional

from app.rag.rag_engine import retrieve_policy_sections
from app.services.llm_provider import get_llm_provider, MockLLMProvider

TOP_K = 4
MAX_HISTORY_TURNS = 6
NOT_FOUND_ANSWER = (
    "I couldn't find anything in this claim's policy or analysis that answers that. "
    "Try rephrasing, or check the Policy Evidence tab."
)

SYSTEM_PROMPT = (
    "You answer questions about one denied healthcare claim for a billing specialist. "
    "Use ONLY the numbered sources provided. After every factual statement, cite the source ID(s) "
    "it came from in square brackets, e.g. [S1] or [S2][S3]. If the sources don't answer the question, "
    "say so plainly and don't guess. Never invent policy language, clinical facts, section numbers, or "
    "page numbers. Be concise: a few sentences or a short list. This is not legal or medical advice."
)

_STOPWORDS = {
    "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for", "from", "has", "have",
    "how", "i", "if", "in", "is", "it", "its", "of", "on", "or", "our", "should", "that", "the", "their",
    "this", "to", "was", "we", "what", "when", "which", "who", "why", "will", "with", "without", "would",
    "you", "claim", "policy", "patient",
}
_CITATION_RE = re.compile(r"\[(S\d+)\]")


def _tokens(text: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if w not in _STOPWORDS and len(w) > 1}


def _sentences(text: str) -> List[str]:
    return [s.strip() for s in re.split(r"(?<=[.!?])\s+", " ".join((text or "").split())) if len(s.strip()) > 20]


def _build_sources(
    policy_chunks: List[Dict[str, Any]],
    matched_requirements: List[Dict[str, Any]],
    claim: Optional[Dict[str, Any]] = None,
) -> List[Dict[str, Any]]:
    sources = []
    claim = claim or {}
    # The insurer's own rejection wording, so "why was this denied/rejected?"
    # is answerable from the claim record rather than only from policy text.
    headline = ""
    if claim.get("denialCode") or claim.get("denialReason"):
        headline = "The claim was rejected/denied"
        headline += f" with code {claim['denialCode']}" if claim.get("denialCode") else ""
        headline += f" because: {claim['denialReason'].rstrip('.')}." if claim.get("denialReason") else "."
    rejection = " ".join(s for s in [headline, claim.get("eobExplanation") or ""] if s)
    if rejection:
        sources.append({
            "id": "S1",
            "kind": "claim",
            "label": f"Rejection letter, claim {claim.get('claimId', '')}".strip(),
            "section": None,
            "page": None,
            "relevance": None,
            "text": rejection,
        })
    for chunk in policy_chunks:
        sources.append({
            "id": f"S{len(sources) + 1}",
            "kind": "policy",
            "label": f"{chunk.get('policyName', 'Policy')}, {chunk.get('section', 'Section')}, Page {chunk.get('page', '?')}",
            "section": chunk.get("section"),
            "page": chunk.get("page"),
            "relevance": chunk.get("relevance"),
            "text": chunk.get("text", ""),
        })
    for r in matched_requirements or []:
        sources.append({
            "id": f"S{len(sources) + 1}",
            "kind": "analysis",
            "label": f"Analysis: {r.get('requirementId', 'requirement')} ({r.get('status', 'UNKNOWN')})",
            "section": r.get("section"),
            "page": r.get("source"),
            "relevance": None,
            "text": (
                f"Requirement: {r.get('requirement')} | Status: {r.get('status')} "
                f"(confidence {r.get('confidence', 0)}%) | Patient evidence: {r.get('patientEvidence')}"
                + (" | This evidence is missing or incomplete in the documents provided."
                   if r.get("status") in ("NOT_FOUND", "PARTIAL") else "")
            ),
        })
    return sources


def _claim_header(claim: Dict[str, Any]) -> str:
    fields = ["claimId", "payer", "procedure", "procedureCode", "diagnosisCode", "denialCode", "denialReason", "amount", "dateOfService"]
    return "; ".join(f"{f}: {claim.get(f)}" for f in fields if claim.get(f) not in (None, ""))


def _extractive_answer(question: str, sources: List[Dict[str, Any]]) -> Dict[str, Any]:
    q = _tokens(question)
    scored = []
    for src in sources:
        pieces = _sentences(src["text"]) if src["kind"] in ("policy", "claim") else [src["text"]]
        for sentence in pieces:
            overlap = len(q & _tokens(sentence))
            if overlap:
                # Prefer policy text; analysis rows are a supplement.
                scored.append((overlap + (0.5 if src["kind"] == "policy" else 0), sentence, src["id"]))
    scored.sort(key=lambda x: x[0], reverse=True)

    seen, lines = set(), []
    for _, sentence, sid in scored:
        if sentence in seen:
            continue
        seen.add(sentence)
        lines.append(f"- {sentence} [{sid}]")
        if len(lines) == 3:
            break

    if not lines:
        return {"answer": NOT_FOUND_ANSWER, "grounded": False}
    return {"answer": "Most relevant passages:\n" + "\n".join(lines), "grounded": True}


def _strip_unknown_citations(answer: str, valid_ids: set) -> str:
    return _CITATION_RE.sub(lambda m: m.group(0) if m.group(1) in valid_ids else "", answer)


def answer_question(
    policy_id: str,
    question: str,
    claim: Dict[str, Any],
    matched_requirements: Optional[List[Dict[str, Any]]] = None,
    history: Optional[List[Dict[str, str]]] = None,
) -> Dict[str, Any]:
    question = (question or "").strip()
    if not question:
        raise ValueError("Question is empty.")

    policy_chunks = retrieve_policy_sections(policy_id, question, TOP_K)
    sources = _build_sources(policy_chunks, matched_requirements or [], claim)
    valid_ids = {s["id"] for s in sources}

    provider = get_llm_provider()
    if isinstance(provider, MockLLMProvider):
        result = _extractive_answer(question, sources)
        mode = "extractive"
    else:
        context = "\n\n".join(f"[{s['id']}] ({s['label']})\n{s['text']}" for s in sources)
        turns = [
            f"{'User' if t.get('role') == 'user' else 'Assistant'}: {t.get('content', '')}"
            for t in (history or [])[-MAX_HISTORY_TURNS:]
        ]
        prompt = (
            f"CLAIM: {_claim_header(claim or {})}\n\n"
            f"SOURCES:\n{context}\n\n"
            + ("CONVERSATION SO FAR:\n" + "\n".join(turns) + "\n\n" if turns else "")
            + f"QUESTION: {question}"
        )
        raw = provider.complete(SYSTEM_PROMPT, prompt, max_tokens=700)
        answer = _strip_unknown_citations(raw, valid_ids).strip()
        result = {"answer": answer or NOT_FOUND_ANSWER, "grounded": bool(_CITATION_RE.search(answer))}
        mode = "llm"

    cited = set(_CITATION_RE.findall(result["answer"]))
    return {
        "answer": result["answer"],
        "grounded": result["grounded"],
        "mode": mode,
        "citations": [
            {k: s[k] for k in ("id", "kind", "label", "section", "page", "relevance", "text")}
            for s in sources if s["id"] in cited
        ],
    }
