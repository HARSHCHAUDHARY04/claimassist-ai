import logging
from fastapi import APIRouter, HTTPException

from app.models.schemas import ClaimChatRequest
from app.rag.rag_engine import PolicyNotIndexedError
from app.services.claim_chat import answer_question

logger = logging.getLogger("claimassist.router.chat")
router = APIRouter()


@router.post("/claim-chat")
def claim_chat(req: ClaimChatRequest):
    try:
        result = answer_question(
            req.policyId,
            req.question,
            req.claim,
            req.matchedRequirements,
            [t.model_dump() for t in req.history],
        )
        return {"success": True, "data": result}
    except PolicyNotIndexedError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except Exception as exc:
        logger.exception("claim_chat failed")
        raise HTTPException(status_code=500, detail=f"Claim chat failed: {exc}")
