"""
Demo denial-code dictionary.

This is intentionally a small, illustrative dictionary for a college
prototype and is NOT an authoritative source of CARC/RARC codes.
Unknown codes are handled gracefully via `get_denial_info`.

Each entry carries:
  - category / explanation: what the denial means
  - resolution: "appeal" (argue the payer's decision), "corrected_claim"
    (fix and resubmit rather than appeal), or "not_appealable" (a patient
    responsibility adjustment, not a coverage decision)
  - appealPrior: a rough 0-1 prior for how often this kind of denial is
    overturned. Used only to triage claims *before* clinical analysis has
    produced a real appealability score. Illustrative, not empirical.
  - recommendedAction: next step for the billing team
  - requiredDocuments: what to gather before appealing / resubmitting
  - appealStrategy: the argument the appeal letter leads with
"""

import re

DENIAL_CODES = {
    "CO-4": {
        "category": "Modifier Missing/Inconsistent",
        "explanation": (
            "The procedure code is inconsistent with the modifier used, or a "
            "required modifier is missing."
        ),
        "resolution": "corrected_claim",
        "appealPrior": 0.75,
        "recommendedAction": "Review the CPT/HCPCS modifier requirements and submit a corrected claim.",
        "requiredDocuments": [
            "Corrected claim with the appropriate modifier",
            "Operative/procedure note supporting the modifier",
        ],
        "appealStrategy": (
            "The service was rendered as documented; the original submission omitted or misapplied a "
            "modifier. The enclosed documentation supports the corrected coding."
        ),
    },
    "CO-11": {
        "category": "Diagnosis Inconsistent with Procedure",
        "explanation": "The diagnosis code submitted is inconsistent with the procedure performed.",
        "resolution": "appeal",
        "appealPrior": 0.6,
        "recommendedAction": (
            "Confirm ICD-10 coding against the clinical notes; resubmit with the correct diagnosis or "
            "appeal with documentation linking the diagnosis to the procedure."
        ),
        "requiredDocuments": [
            "Clinical notes documenting the diagnosis",
            "Physician rationale linking the diagnosis to the procedure",
        ],
        "appealStrategy": (
            "The patient's documented diagnosis directly supports the procedure performed, as shown in "
            "the enclosed clinical notes."
        ),
    },
    "CO-16": {
        "category": "Missing/Incomplete Information",
        "explanation": (
            "Claim was denied because required information (e.g. a modifier, "
            "referral, or supporting documentation) was missing or incomplete."
        ),
        "resolution": "corrected_claim",
        "appealPrior": 0.8,
        "recommendedAction": "Identify the missing element from the remark code and resubmit with it attached.",
        "requiredDocuments": [
            "The specific missing information named in the remark code",
            "Corrected claim form",
        ],
        "appealStrategy": (
            "The information the payer identified as missing is now provided in full with this submission."
        ),
    },
    "CO-18": {
        "category": "Duplicate Claim/Service",
        "explanation": (
            "Service was denied because it is an exact duplicate of a claim "
            "or service already submitted and adjudicated."
        ),
        "resolution": "appeal",
        "appealPrior": 0.15,
        "recommendedAction": (
            "Check whether the original claim was paid. Appeal only if the services were distinct "
            "(e.g. separate sessions or sites), using the appropriate modifier."
        ),
        "requiredDocuments": [
            "Documentation showing the services were separate and distinct",
            "Timestamps or session notes for each service",
        ],
        "appealStrategy": (
            "The services billed were separate and distinct encounters, not a duplicate submission, as "
            "shown in the enclosed records."
        ),
    },
    "CO-22": {
        "category": "Coordination of Benefits",
        "explanation": "This care may be covered by another payer per coordination of benefits.",
        "resolution": "corrected_claim",
        "appealPrior": 0.5,
        "recommendedAction": (
            "Verify primary/secondary coverage with the patient; bill the primary payer first or "
            "provide proof that this payer is primary."
        ),
        "requiredDocuments": [
            "Coordination-of-benefits information from the patient",
            "Primary payer's EOB, if applicable",
        ],
        "appealStrategy": (
            "This payer is the member's primary coverage for the date of service, as confirmed by the "
            "enclosed coordination-of-benefits documentation."
        ),
    },
    "CO-27": {
        "category": "Coverage Terminated",
        "explanation": "Expenses were incurred after the patient's coverage terminated.",
        "resolution": "appeal",
        "appealPrior": 0.2,
        "recommendedAction": (
            "Verify eligibility on the date of service. Appeal only if eligibility records show "
            "active coverage; otherwise bill the correct payer or the patient."
        ),
        "requiredDocuments": ["Eligibility verification for the date of service"],
        "appealStrategy": (
            "The member's coverage was active on the date of service, as shown by the enclosed "
            "eligibility verification."
        ),
    },
    "CO-29": {
        "category": "Timely Filing",
        "explanation": (
            "Claim was denied because it was submitted after the payer's "
            "timely filing limit had expired."
        ),
        "resolution": "appeal",
        "appealPrior": 0.25,
        "recommendedAction": (
            "Appeal only with proof of timely original submission (clearinghouse acceptance report) "
            "or a qualifying delay reason."
        ),
        "requiredDocuments": [
            "Clearinghouse acceptance report or proof of original submission date",
            "Documentation of any qualifying delay",
        ],
        "appealStrategy": (
            "The claim was originally submitted within the payer's timely filing limit, as shown by the "
            "enclosed proof of submission."
        ),
    },
    "CO-45": {
        "category": "Charge Exceeds Fee Schedule",
        "explanation": (
            "The charge exceeds the maximum allowable amount under the "
            "payer's fee schedule or contracted rate."
        ),
        "resolution": "not_appealable",
        "appealPrior": 0.1,
        "recommendedAction": (
            "Usually a contractual write-off. Appeal only if the allowed amount doesn't match the "
            "contracted rate."
        ),
        "requiredDocuments": ["Payer contract / fee schedule showing the correct rate"],
        "appealStrategy": (
            "The allowed amount applied is inconsistent with the contracted fee schedule enclosed."
        ),
    },
    "CO-50": {
        "category": "Medical Necessity",
        "explanation": (
            "Service was denied because the payer determined that medical "
            "necessity requirements were not sufficiently demonstrated in "
            "the submitted documentation."
        ),
        "resolution": "appeal",
        "appealPrior": 0.7,
        "recommendedAction": (
            "Appeal with clinical documentation mapped to each of the payer's medical-necessity "
            "criteria."
        ),
        "requiredDocuments": [
            "Clinical notes documenting symptom duration and severity",
            "Conservative treatment history and outcome",
            "Physician letter of medical necessity",
        ],
        "appealStrategy": (
            "The patient's clinical record satisfies each of the payer's published medical-necessity "
            "criteria for this service, as mapped requirement-by-requirement below."
        ),
    },
    "CO-96": {
        "category": "Non-Covered Charge",
        "explanation": (
            "Charge is considered non-covered under the terms of the "
            "member's benefit plan."
        ),
        "resolution": "appeal",
        "appealPrior": 0.3,
        "recommendedAction": (
            "Check the plan's benefit exclusions. Appeal if the service falls under a covered benefit "
            "or an exception applies."
        ),
        "requiredDocuments": [
            "Plan benefit language showing coverage",
            "Clinical documentation supporting an exception",
        ],
        "appealStrategy": (
            "The service falls within a covered benefit under the member's plan, per the policy language "
            "cited below."
        ),
    },
    "CO-97": {
        "category": "Bundled/Included Service",
        "explanation": (
            "The benefit for this service is included in the payment or "
            "allowance for another service that has already been adjudicated."
        ),
        "resolution": "appeal",
        "appealPrior": 0.4,
        "recommendedAction": (
            "Check NCCI edits. If the service was separate and distinct, resubmit with modifier 59 or "
            "an X{EPSU} modifier and supporting notes."
        ),
        "requiredDocuments": [
            "Documentation that the service was separate and distinct",
            "Corrected claim with the appropriate modifier",
        ],
        "appealStrategy": (
            "The service was separate and distinct from the service it was bundled with, and is separately "
            "reimbursable."
        ),
    },
    "CO-109": {
        "category": "Wrong Payer",
        "explanation": "The claim/service is not covered by this payer; it should be sent to the correct payer.",
        "resolution": "corrected_claim",
        "appealPrior": 0.3,
        "recommendedAction": "Identify the correct payer (e.g. a Medicare Advantage or Medicaid plan) and submit there.",
        "requiredDocuments": ["Updated insurance information from the patient"],
        "appealStrategy": (
            "This payer is responsible for the member's coverage on the date of service, per the enclosed "
            "eligibility records."
        ),
    },
    "CO-119": {
        "category": "Benefit Maximum Reached",
        "explanation": "The benefit maximum for this time period or occurrence has been reached.",
        "resolution": "appeal",
        "appealPrior": 0.2,
        "recommendedAction": (
            "Verify the benefit accumulator. Appeal if visits were miscounted or if the plan allows a "
            "medical-necessity exception."
        ),
        "requiredDocuments": [
            "Visit history for the benefit period",
            "Medical necessity letter for exception requests",
        ],
        "appealStrategy": (
            "The benefit limit was applied in error, or continued treatment qualifies for a "
            "medical-necessity exception as documented."
        ),
    },
    "CO-151": {
        "category": "Frequency/Units Not Supported",
        "explanation": (
            "Payment was adjusted because the payer deems the information submitted does not support "
            "this many services or this frequency."
        ),
        "resolution": "appeal",
        "appealPrior": 0.6,
        "recommendedAction": "Appeal with documentation justifying the number or frequency of services.",
        "requiredDocuments": [
            "Clinical notes justifying the frequency/units",
            "Treatment plan with goals and progress",
        ],
        "appealStrategy": (
            "The number and frequency of services billed were clinically necessary, as documented in the "
            "treatment plan and progress notes."
        ),
    },
    "CO-167": {
        "category": "Diagnosis Not Covered",
        "explanation": "The diagnosis (or diagnoses) submitted is not covered.",
        "resolution": "appeal",
        "appealPrior": 0.35,
        "recommendedAction": (
            "Confirm diagnosis coding is complete and most specific; appeal if a covered secondary "
            "diagnosis supports the service."
        ),
        "requiredDocuments": [
            "Clinical notes with all relevant diagnoses",
            "Policy language listing covered diagnoses",
        ],
        "appealStrategy": (
            "The patient's documented diagnoses include conditions for which this service is covered under "
            "the policy cited below."
        ),
    },
    "CO-197": {
        "category": "Prior Authorization Absent",
        "explanation": "Precertification, authorization, or notification was absent.",
        "resolution": "appeal",
        "appealPrior": 0.55,
        "recommendedAction": (
            "Check whether an authorization exists under another number. Otherwise request retroactive "
            "authorization, citing urgency and medical necessity."
        ),
        "requiredDocuments": [
            "Authorization number or proof of the authorization request",
            "Documentation of urgency, if the service couldn't wait",
            "Clinical documentation of medical necessity",
        ],
        "appealStrategy": (
            "Authorization was obtained or requested, or the service met the criteria for retroactive "
            "authorization, and the service was medically necessary as documented."
        ),
    },
    "CO-236": {
        "category": "Procedure Combination Not Compatible (NCCI)",
        "explanation": (
            "This procedure or procedure/modifier combination is not compatible with another procedure "
            "or modifier provided on the same day."
        ),
        "resolution": "corrected_claim",
        "appealPrior": 0.5,
        "recommendedAction": "Review NCCI procedure-to-procedure edits; resubmit with a correct modifier if the services were distinct.",
        "requiredDocuments": [
            "Procedure notes showing separate anatomical sites or sessions",
            "Corrected claim with modifier",
        ],
        "appealStrategy": (
            "The procedures were performed at separate sites or sessions and qualify for an NCCI "
            "modifier exception."
        ),
    },
    "CO-252": {
        "category": "Attachment Required",
        "explanation": "An attachment or other documentation is required to adjudicate this claim.",
        "resolution": "corrected_claim",
        "appealPrior": 0.8,
        "recommendedAction": "Send the requested attachment with the claim reference number.",
        "requiredDocuments": ["The attachment named in the remark code (notes, reports, or invoices)"],
        "appealStrategy": "The documentation required to adjudicate this claim is enclosed.",
    },
    "PR-1": {
        "category": "Patient Deductible",
        "explanation": (
            "Amount applied to the member's deductible; this is a patient "
            "responsibility adjustment rather than a denial of coverage."
        ),
        "resolution": "not_appealable",
        "appealPrior": 0.05,
        "recommendedAction": "Bill the patient. Not an appealable coverage denial.",
        "requiredDocuments": [],
        "appealStrategy": "",
    },
    "PR-2": {
        "category": "Patient Coinsurance",
        "explanation": (
            "Amount applied to the member's coinsurance; this is a patient "
            "responsibility adjustment rather than a denial of coverage."
        ),
        "resolution": "not_appealable",
        "appealPrior": 0.05,
        "recommendedAction": "Bill the patient. Not an appealable coverage denial.",
        "requiredDocuments": [],
        "appealStrategy": "",
    },
    "PR-3": {
        "category": "Patient Copayment",
        "explanation": "Amount applied to the member's copayment; a patient responsibility adjustment.",
        "resolution": "not_appealable",
        "appealPrior": 0.05,
        "recommendedAction": "Bill the patient. Not an appealable coverage denial.",
        "requiredDocuments": [],
        "appealStrategy": "",
    },
    "PR-204": {
        "category": "Not Covered by Benefit Plan",
        "explanation": "This service/equipment/drug is not covered under the patient's current benefit plan.",
        "resolution": "appeal",
        "appealPrior": 0.25,
        "recommendedAction": (
            "Confirm the plan's exclusions. Appeal only if an exception or a covered benefit applies; "
            "otherwise the patient may be responsible (with a signed waiver/ABN)."
        ),
        "requiredDocuments": [
            "Plan documents showing coverage or an exception process",
            "Signed patient waiver/ABN, if applicable",
        ],
        "appealStrategy": (
            "The service is covered under the member's plan, or qualifies for the plan's exception "
            "process, as set out below."
        ),
    },
    "OA-23": {
        "category": "Prior Payer Adjudication",
        "explanation": "Adjusted for the impact of prior payer(s) adjudication, including payments and/or adjustments.",
        "resolution": "corrected_claim",
        "appealPrior": 0.2,
        "recommendedAction": "Reconcile against the primary payer's EOB; resubmit if the secondary calculation is wrong.",
        "requiredDocuments": ["Primary payer's EOB"],
        "appealStrategy": (
            "The secondary payment was calculated incorrectly given the primary payer's adjudication "
            "enclosed."
        ),
    },
}

UNKNOWN_CODE_FALLBACK = {
    "category": "Unknown / Unmapped Denial Code",
    "explanation": (
        "This denial code is not present in the demo dictionary. Manual "
        "review is required to determine the denial category and whether "
        "an appeal is appropriate."
    ),
    "resolution": "appeal",
    "appealPrior": 0.4,
    "recommendedAction": "Look up the code and any remark codes on the EOB, then decide whether to appeal.",
    "requiredDocuments": [],
    "appealStrategy": "",
}

_CODE_RE = re.compile(r"^\s*([A-Za-z]{2})\s*-?\s*(\d{1,3})\s*$")


def normalize_code(code: str) -> str:
    """"co50", "CO 50" and "CO-50" all normalize to "CO-50"."""
    match = _CODE_RE.match(code or "")
    if not match:
        return (code or "").strip().upper()
    return f"{match.group(1).upper()}-{int(match.group(2))}"


def get_denial_info(code: str) -> dict:
    if not code:
        return {"code": None, "known": False, **UNKNOWN_CODE_FALLBACK}
    normalized = normalize_code(code)
    info = DENIAL_CODES.get(normalized)
    return {"code": normalized, "known": info is not None, **(info or UNKNOWN_CODE_FALLBACK)}
