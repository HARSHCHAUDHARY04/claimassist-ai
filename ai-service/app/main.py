import hmac
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.routers import parse, evidence, policy, rag, appeal, chat

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger("claimassist.main")


def validate_config():
    """Fail fast on a misconfigured service (runs once at startup)."""
    backend = os.getenv("VECTOR_STORE", "faiss").lower()
    if backend == "qdrant" and not os.getenv("QDRANT_URL"):
        raise ValueError("VECTOR_STORE=qdrant requires QDRANT_URL to be set in environment.")

    packet_dir = os.getenv("PACKET_OUTPUT_DIR", "./storage/packets")
    os.makedirs(packet_dir, exist_ok=True)

    provider = os.getenv("LLM_PROVIDER", "mock").lower()
    if provider in ("gemini", "anthropic"):
        api_key = os.getenv("LLM_API_KEY") or os.getenv("GEMINI_API_KEY") or os.getenv("ANTHROPIC_API_KEY")
        if not api_key:
            raise ValueError(f"LLM_PROVIDER={provider} requires LLM_API_KEY to be set in environment.")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    validate_config()
    yield


app = FastAPI(
    title="ClaimAssist AI - AI Service",
    description="Claim parsing, RAG policy retrieval, clinical evidence extraction, "
                "requirement matching, and appeal generation for the ClaimAssist AI prototype. "
                "Educational prototype — synthetic data only.",
    version="1.1.0",
    lifespan=lifespan,
)

ALLOWED_ORIGIN = os.getenv("ALLOWED_ORIGIN", "http://127.0.0.1:5001")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[ALLOWED_ORIGIN],  # restrict to the Node backend origin
    allow_methods=["*"],
    allow_headers=["*"],
)


INTERNAL_TOKEN = os.getenv("AI_SERVICE_TOKEN", "")


@app.middleware("http")
async def require_internal_token(request: Request, call_next):
    # CORS only limits browsers; this shared secret stops anyone else from
    # calling the AI endpoints directly. Only the Node backend knows it.
    # Unset (local development) = open, so the service still runs standalone.
    if INTERNAL_TOKEN and request.url.path.startswith("/ai"):
        supplied = request.headers.get("x-internal-token", "")
        if not hmac.compare_digest(supplied, INTERNAL_TOKEN):
            return JSONResponse(status_code=401, content={"success": False, "error": "Unauthorized."})
    return await call_next(request)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    logger.exception("Unhandled exception on %s %s", request.method, request.url.path)
    return JSONResponse(
        status_code=500,
        content={"success": False, "error": "Internal AI service error. Please try again."},
    )


@app.get("/health")
def health():
    from app.services.document_processor import ocr_available
    from app.rag.policy_indexer import retriever_status
    return {"status": "ok", "service": "claimassist-ai-service", "ocr": ocr_available(), "retrieval": retriever_status()}


app.include_router(parse.router, prefix="/ai", tags=["Claim Parsing"])
app.include_router(evidence.router, prefix="/ai", tags=["Clinical Evidence"])
app.include_router(policy.router, prefix="/ai", tags=["Policy Indexing"])
app.include_router(rag.router, prefix="/ai", tags=["RAG & Matching"])
app.include_router(appeal.router, prefix="/ai", tags=["Appeal Generation"])
app.include_router(chat.router, prefix="/ai", tags=["Claim Chat"])
