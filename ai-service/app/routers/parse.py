import json
import logging
from fastapi import APIRouter, HTTPException

from app.models.schemas import ParseClaimRequest, ParseClaimsBatchRequest
from app.services import claim_parser, document_processor
from app.data.denial_codes import get_denial_info

logger = logging.getLogger("claimassist.router.parse")
router = APIRouter()


@router.post("/parse-claim")
def parse_claim(req: ParseClaimRequest):
    try:
        if req.jsonPayload is not None:
            parsed = claim_parser.parse_claim_json(req.jsonPayload)
        elif req.rawText is not None:
            parsed = claim_parser.parse_claim_text(req.rawText)
        elif req.filePath is not None:
            if req.fileType == "csv":
                import pandas as pd
                df = pd.read_csv(req.filePath)
                if df.empty:
                    raise HTTPException(status_code=422, detail="CSV file is empty.")
                parsed = claim_parser.parse_claim_csv_row(df.iloc[0].to_dict())
            elif req.fileType == "json":
                with open(req.filePath, "r", encoding="utf-8") as f:
                    parsed = claim_parser.parse_claim_json(json.load(f))
            else:
                text = document_processor.extract_text(req.filePath)
                parsed = claim_parser.parse_claim_text(text)
        else:
            raise HTTPException(status_code=422, detail="Provide filePath, rawText, or jsonPayload.")

        if parsed.get("denialCode"):
            parsed["denialInfo"] = get_denial_info(parsed["denialCode"])
        return {"success": True, "data": parsed}

    except document_processor.DocumentProcessingError as exc:
        raise HTTPException(status_code=422, detail=str(exc))
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("parse_claim failed")
        raise HTTPException(status_code=500, detail=f"Claim parsing failed: {exc}")


MAX_BATCH_ROWS = 500


@router.post("/parse-claims-batch")
def parse_claims_batch(req: ParseClaimsBatchRequest):
    """Parse every row of a CSV (or every object in a JSON array) into claim fields."""
    try:
        if req.fileType == "json" or req.filePath.lower().endswith(".json"):
            with open(req.filePath, "r", encoding="utf-8") as f:
                payload = json.load(f)
            rows = payload if isinstance(payload, list) else payload.get("claims", [])
            parsed_rows = [claim_parser.parse_claim_json(r) for r in rows if isinstance(r, dict)]
        else:
            import pandas as pd
            df = pd.read_csv(req.filePath, dtype=str, keep_default_na=True)
            parsed_rows = [claim_parser.parse_claim_csv_row(r) for r in df.to_dict(orient="records")]

        if not parsed_rows:
            raise HTTPException(status_code=422, detail="The file contains no claim rows.")
        if len(parsed_rows) > MAX_BATCH_ROWS:
            raise HTTPException(status_code=422, detail=f"Batch limit is {MAX_BATCH_ROWS} claims per file.")

        for i, parsed in enumerate(parsed_rows, start=1):
            parsed["row"] = i
            parsed["denialInfo"] = get_denial_info(parsed["denialCode"]) if parsed.get("denialCode") else None
        return {"success": True, "data": parsed_rows}

    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("parse_claims_batch failed")
        raise HTTPException(status_code=422, detail=f"Could not read batch file: {exc}")


@router.get("/denial-codes/{code}")
def denial_code_lookup(code: str):
    return {"success": True, "data": get_denial_info(code)}


@router.get("/denial-codes")
def denial_code_list():
    from app.data.denial_codes import DENIAL_CODES
    return {"success": True, "data": DENIAL_CODES}
