from typing import Optional, List, Dict, Any
from pydantic import BaseModel


class ParseClaimRequest(BaseModel):
    filePath: Optional[str] = None
    rawText: Optional[str] = None
    jsonPayload: Optional[Dict[str, Any]] = None
    fileType: Optional[str] = None  # pdf | txt | csv | json


class ExtractEvidenceRequest(BaseModel):
    filePath: Optional[str] = None
    # Several clinical documents for one claim (e.g. the original notes plus
    # a report uploaded later to fix a gap); read together as one record.
    filePaths: Optional[List[str]] = None
    rawText: Optional[str] = None


class IndexPolicyRequest(BaseModel):
    policyId: str
    payer: str
    policyName: str
    filePath: Optional[str] = None
    rawText: Optional[str] = None


class RetrievePolicyRequest(BaseModel):
    policyId: str
    query: str
    topK: int = 5


class ExtractRequirementsRequest(BaseModel):
    policyChunks: List[Dict[str, Any]]


class MatchEvidenceRequest(BaseModel):
    requirements: List[Dict[str, Any]]
    evidence: Dict[str, Any]


class ScoreRequest(BaseModel):
    matchedRequirements: List[Dict[str, Any]]
    evidenceCompleteness: float
    denialCodeKnown: bool


class GenerateAppealRequest(BaseModel):
    claim: Dict[str, Any]
    denialInfo: Dict[str, Any]
    policySections: List[Dict[str, Any]]
    matchedRequirements: List[Dict[str, Any]]
    appealability: Dict[str, Any]


class GeneratePacketRequest(BaseModel):
    claim: Dict[str, Any]
    denialInfo: Dict[str, Any]
    matchedRequirements: List[Dict[str, Any]]
    evidence: Dict[str, Any]
    appeal: Dict[str, Any]
    appealability: Dict[str, Any]
    reviewerStatus: Optional[str] = "Pending Review"
    outputFileName: Optional[str] = None


class ParseClaimsBatchRequest(BaseModel):
    filePath: str
    fileType: Optional[str] = None  # csv | json


class GapAdviceRequest(BaseModel):
    matchedRequirements: List[Dict[str, Any]]
    clinicalEvidence: Dict[str, Any] = {}
    denialCodeKnown: bool = True
    denialInfo: Optional[Dict[str, Any]] = None


class ChatTurn(BaseModel):
    role: str  # user | assistant
    content: str


class ClaimChatRequest(BaseModel):
    policyId: str
    question: str
    claim: Dict[str, Any] = {}
    matchedRequirements: List[Dict[str, Any]] = []
    history: List[ChatTurn] = []


class TranslateAppealRequest(BaseModel):
    claim: Dict[str, Any]
    denialInfo: Dict[str, Any]
    policySections: List[Dict[str, Any]]
    matchedRequirements: List[Dict[str, Any]]
    appealability: Dict[str, Any]
    language: str = "hi"


class OmbudsmanComplaintRequest(BaseModel):
    claim: Dict[str, Any]
    denialInfo: Dict[str, Any]
    policySections: List[Dict[str, Any]]
    matchedRequirements: List[Dict[str, Any]]
    appealability: Dict[str, Any]
    grievance: Dict[str, Any]
