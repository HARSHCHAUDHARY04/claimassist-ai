"""
Demo rejection-reason dictionary for Indian health insurance claims.

Indian insurers and TPAs don't share a standard code set the way US payers
use CARC/RARC codes, so this prototype uses short mnemonic codes (e.g.
"MED-NEC") for the rejection / deduction reasons that come up most often in
cashless and reimbursement claims. It is illustrative for a college
prototype and NOT legal or regulatory advice; IRDAI references are summaries
of the Master Circular on Health Insurance (May 2024) and earlier
standardisation guidelines. Unknown codes are handled via `get_denial_info`.

Each entry carries:
  - category / explanation: what the rejection means
  - resolution: "appeal" (contest the insurer's decision), "corrected_claim"
    (fix and resubmit rather than contest), or "not_appealable" (a policy
    term the member is bound by, not a coverage decision)
  - appealPrior: a rough 0-1 prior for how often this kind of rejection is
    overturned. Used only to triage claims *before* clinical analysis has
    produced a real appealability score. Illustrative, not empirical.
  - recommendedAction: next step for the hospital / claims desk
  - requiredDocuments: what to gather before filing the grievance
  - appealStrategy: the argument the grievance letter leads with
"""

import re

DENIAL_CODES = {
    "MED-NEC": {
        "category": "Hospitalisation Not Medically Necessary",
        "explanation": (
            "The insurer considers the admission or procedure not medically necessary, or treatable "
            "on an outpatient (OPD) basis."
        ),
        "resolution": "appeal",
        "appealPrior": 0.55,
        "recommendedAction": (
            "Gather the treating doctor's notes showing symptom duration, conservative treatment tried, "
            "and why admission/surgery was required, then file a grievance with the insurer's GRO."
        ),
        "requiredDocuments": [
            "Treating doctor's clinical notes and indoor case papers",
            "Record of conservative treatment (physiotherapy, medicines) and its outcome",
            "Investigation reports (MRI, X-ray, blood tests) supporting the diagnosis",
            "Doctor's certificate explaining why hospitalisation was necessary",
        ],
        "appealStrategy": (
            "The hospitalisation was medically necessary under the policy's own criteria. The enclosed "
            "records document the duration of symptoms, the conservative treatment that failed, and the "
            "treating doctor's rationale for admission."
        ),
    },
    "DIAG-ONLY": {
        "category": "Admission Primarily for Investigation",
        "explanation": (
            "The insurer states the patient was admitted mainly for diagnostic tests or evaluation, "
            "without active treatment."
        ),
        "resolution": "appeal",
        "appealPrior": 0.45,
        "recommendedAction": "Show the active treatment given during the stay (medication, procedures, monitoring).",
        "requiredDocuments": [
            "Indoor case papers and treatment chart",
            "Medication administration record",
            "Discharge summary listing treatment given",
        ],
        "appealStrategy": (
            "The admission involved active treatment, not only investigation, as shown in the enclosed "
            "treatment chart and discharge summary."
        ),
    },
    "DOCS-INCOMPLETE": {
        "category": "Documents Incomplete / Not Submitted",
        "explanation": "The claim was closed or rejected because required documents were not submitted.",
        "resolution": "corrected_claim",
        "appealPrior": 0.8,
        "recommendedAction": "Submit the missing documents listed in the insurer's deficiency letter and request reopening.",
        "requiredDocuments": [
            "Documents listed in the insurer's query / deficiency letter",
            "Final hospital bill with itemised breakup and payment receipts",
            "Discharge summary and investigation reports",
        ],
        "appealStrategy": (
            "All documents requested by the insurer are now enclosed; we request that the claim be "
            "reopened and assessed on merit."
        ),
    },
    "PED-NONDISCLOSURE": {
        "category": "Non-Disclosure of Pre-Existing Disease",
        "explanation": (
            "The insurer alleges a pre-existing disease (PED) or material fact was not disclosed in the "
            "proposal form."
        ),
        "resolution": "appeal",
        "appealPrior": 0.35,
        "recommendedAction": (
            "Check whether the condition was actually diagnosed or treated before the policy began, and "
            "whether the policy has completed the 60-month moratorium period."
        ),
        "requiredDocuments": [
            "Proposal form and policy schedule (with inception date)",
            "Treating doctor's certificate on date of first diagnosis",
            "Past medical records, if any, showing no prior diagnosis or treatment",
        ],
        "appealStrategy": (
            "The condition was not diagnosed or treated before the policy began, so there was nothing to "
            "disclose. Where the policy has completed 60 months of continuous cover, IRDAI's moratorium "
            "provision bars contesting the policy on grounds of non-disclosure, except for proven fraud."
        ),
    },
    "PED-WAITING": {
        "category": "Pre-Existing Disease Waiting Period",
        "explanation": "The treated condition is treated as pre-existing and the PED waiting period has not been completed.",
        "resolution": "appeal",
        "appealPrior": 0.3,
        "recommendedAction": (
            "Verify whether the condition is actually pre-existing and whether portability or continuity "
            "credit reduces the waiting period (IRDAI caps the PED waiting period at 36 months)."
        ),
        "requiredDocuments": [
            "Policy schedule showing inception and any portability credit",
            "Doctor's certificate on onset and first diagnosis of the condition",
        ],
        "appealStrategy": (
            "The condition treated is not a pre-existing disease as defined in the policy, or the waiting "
            "period has been served once continuity credit is applied."
        ),
    },
    "INITIAL-WAITING": {
        "category": "Initial 30-Day Waiting Period",
        "explanation": "Treatment occurred within the policy's initial waiting period (typically 30 days).",
        "resolution": "appeal",
        "appealPrior": 0.25,
        "recommendedAction": (
            "Check whether hospitalisation was due to an accident (exempt from the initial waiting "
            "period) or whether this is a renewal or ported policy."
        ),
        "requiredDocuments": [
            "Policy schedule and previous policy (for renewals / portability)",
            "Accident records (MLC / FIR) if the admission was due to an accident",
        ],
        "appealStrategy": (
            "The initial waiting period does not apply because the hospitalisation resulted from an "
            "accident, or because cover is continuous from an earlier policy."
        ),
    },
    "SPECIFIC-WAITING": {
        "category": "Specific Disease Waiting Period",
        "explanation": (
            "The condition falls under a listed specific-disease waiting period (e.g. cataract, hernia, "
            "joint replacement) that has not been completed."
        ),
        "resolution": "appeal",
        "appealPrior": 0.3,
        "recommendedAction": "Confirm the diagnosis is actually one of the listed conditions and check continuity credit.",
        "requiredDocuments": [
            "Final diagnosis with ICD-10 code",
            "Policy wording listing specific-disease waiting periods",
        ],
        "appealStrategy": (
            "The condition treated is not among the conditions listed under the specific waiting period "
            "clause, as shown by the documented diagnosis."
        ),
    },
    "PERM-EXCLUSION": {
        "category": "Permanent Policy Exclusion",
        "explanation": "The treatment is listed as a permanent exclusion (e.g. cosmetic, experimental, self-inflicted injury).",
        "resolution": "appeal",
        "appealPrior": 0.2,
        "recommendedAction": "Check whether the treatment was medically necessary (e.g. reconstruction after an accident or illness).",
        "requiredDocuments": [
            "Doctor's certificate on the medical purpose of the treatment",
            "Policy exclusion clause cited in the rejection letter",
        ],
        "appealStrategy": (
            "The treatment was medically necessary and therefore outside the cited exclusion, which applies "
            "to elective or cosmetic treatment only."
        ),
    },
    "MIN-24H": {
        "category": "Less Than 24 Hours Hospitalisation",
        "explanation": (
            "The stay was under 24 hours and the insurer says the procedure is not a listed day-care "
            "procedure."
        ),
        "resolution": "appeal",
        "appealPrior": 0.5,
        "recommendedAction": (
            "Check the policy's day-care procedure list; procedures that need under 24 hours because of "
            "advances in technology are typically covered as day care."
        ),
        "requiredDocuments": [
            "Discharge summary with admission/discharge times",
            "Policy day-care procedure list",
            "Doctor's note on the nature of the procedure and anaesthesia used",
        ],
        "appealStrategy": (
            "The procedure is a day-care procedure that, owing to advances in medical technology, does not "
            "require 24 hours of hospitalisation, and is covered under the policy's day-care benefit."
        ),
    },
    "LATE-INTIMATION": {
        "category": "Late Intimation / Late Submission",
        "explanation": "The claim was intimated or documents were submitted after the time limit in the policy.",
        "resolution": "appeal",
        "appealPrior": 0.6,
        "recommendedAction": (
            "Explain the reason for the delay. IRDAI guidance discourages rejecting otherwise valid claims "
            "solely for delay when the delay is reasonably explained."
        ),
        "requiredDocuments": [
            "Letter explaining the reason for delay, with supporting proof",
            "Complete claim documents",
        ],
        "appealStrategy": (
            "The delay in intimation was for genuine reasons explained in the enclosed letter. The claim is "
            "otherwise admissible and should be assessed on merit."
        ),
    },
    "CASHLESS-DENIED": {
        "category": "Cashless Pre-Authorisation Denied",
        "explanation": (
            "The insurer/TPA declined the cashless pre-authorisation request. This is not a rejection of "
            "the claim itself."
        ),
        "resolution": "appeal",
        "appealPrior": 0.6,
        "recommendedAction": (
            "File a reimbursement claim with full documents, or resubmit pre-authorisation with the "
            "clinical details the TPA asked for."
        ),
        "requiredDocuments": [
            "Pre-authorisation request form and the denial letter",
            "Treating doctor's notes supporting the planned treatment",
            "Investigation reports",
        ],
        "appealStrategy": (
            "Cashless was declined for want of information at the pre-authorisation stage. The enclosed "
            "clinical records establish that the treatment meets the policy's criteria, and the claim "
            "should be admitted."
        ),
    },
    "ROOM-RENT-CAP": {
        "category": "Room Rent Limit — Proportionate Deduction",
        "explanation": (
            "The patient's room exceeded the policy's room-rent limit, so associated charges were reduced "
            "proportionately."
        ),
        "resolution": "appeal",
        "appealPrior": 0.45,
        "recommendedAction": (
            "Check that the deduction wasn't applied to charges that are exempt from proportionate "
            "deduction (such as medicines, consumables, implants and diagnostics), and whether a room in "
            "the eligible category was available."
        ),
        "requiredDocuments": [
            "Itemised hospital bill",
            "Hospital certificate on room availability at admission, if relevant",
        ],
        "appealStrategy": (
            "The proportionate deduction was applied to charges that should not be reduced on account of "
            "room category, as itemised in the enclosed bill."
        ),
    },
    "NON-PAYABLE": {
        "category": "Non-Payable Items Deducted",
        "explanation": "Items on the insurer's non-payable list (consumables, admin charges) were deducted.",
        "resolution": "appeal",
        "appealPrior": 0.4,
        "recommendedAction": (
            "Compare deducted items against IRDAI's standard list of non-payable items and the policy's "
            "consumables cover, if any."
        ),
        "requiredDocuments": ["Itemised hospital bill", "Insurer's settlement letter showing deductions"],
        "appealStrategy": (
            "Some of the deducted items are payable under the policy and are not on the standard list of "
            "non-payable items."
        ),
    },
    "SI-EXHAUSTED": {
        "category": "Sum Insured Exhausted",
        "explanation": "The policy's sum insured for the year has already been used up.",
        "resolution": "not_appealable",
        "appealPrior": 0.1,
        "recommendedAction": "Check for restoration/recharge benefit, cumulative bonus, or a top-up / super top-up policy.",
        "requiredDocuments": ["Policy schedule showing sum insured, cumulative bonus and restoration benefit"],
        "appealStrategy": (
            "The policy's restoration benefit / cumulative bonus provides additional cover that was not "
            "applied when the claim was assessed."
        ),
    },
    "POLICY-LAPSED": {
        "category": "Policy Not in Force",
        "explanation": "The insurer says the policy had lapsed or was not active on the date of admission.",
        "resolution": "appeal",
        "appealPrior": 0.3,
        "recommendedAction": "Check renewal payment dates and whether admission fell within the grace period.",
        "requiredDocuments": ["Premium payment receipts", "Renewal notice and policy schedule"],
        "appealStrategy": (
            "The policy was in force on the date of admission, as the renewal premium was paid within the "
            "grace period (receipts enclosed)."
        ),
    },
    "NON-NETWORK": {
        "category": "Excluded / Non-Network Hospital",
        "explanation": "Treatment was taken at a hospital the insurer has excluded or that is outside its network.",
        "resolution": "appeal",
        "appealPrior": 0.35,
        "recommendedAction": (
            "For non-network hospitals, claim reimbursement. For excluded hospitals, show the admission "
            "was an emergency."
        ),
        "requiredDocuments": ["Emergency admission notes", "Hospital registration details"],
        "appealStrategy": (
            "The admission was a medical emergency requiring treatment at the nearest available hospital, "
            "as documented in the enclosed emergency notes."
        ),
    },
    "OPD-NOT-COVERED": {
        "category": "Outpatient Treatment Not Covered",
        "explanation": "The insurer classifies the treatment as outpatient (OPD), which the policy does not cover.",
        "resolution": "appeal",
        "appealPrior": 0.3,
        "recommendedAction": "Show that the treatment required admission or qualifies as a day-care procedure.",
        "requiredDocuments": ["Admission and discharge records", "Doctor's certificate on the need for admission"],
        "appealStrategy": (
            "The treatment required hospitalisation (or qualifies as day care) and is therefore covered as "
            "in-patient treatment."
        ),
    },
    "COPAY": {
        "category": "Co-Payment Deduction",
        "explanation": "A co-payment percentage specified in the policy was deducted from the claim.",
        "resolution": "not_appealable",
        "appealPrior": 0.1,
        "recommendedAction": "Verify the co-pay percentage and conditions against the policy schedule.",
        "requiredDocuments": ["Policy schedule showing co-payment terms"],
        "appealStrategy": "The co-payment was applied at a higher rate than the policy schedule specifies.",
    },
    "DUPLICATE": {
        "category": "Duplicate Claim",
        "explanation": "The insurer believes this claim was already submitted or settled.",
        "resolution": "corrected_claim",
        "appealPrior": 0.5,
        "recommendedAction": "Compare with earlier claims for the same patient; clarify if this is a separate admission.",
        "requiredDocuments": ["Claim numbers and dates of earlier admissions", "Separate discharge summaries"],
        "appealStrategy": "This claim relates to a separate admission, as shown by the distinct dates and records.",
    },
    "FRAUD-SUSPECT": {
        "category": "Suspected Misrepresentation / Fraud",
        "explanation": "The insurer has rejected the claim citing suspected fraud or misrepresentation.",
        "resolution": "appeal",
        "appealPrior": 0.15,
        "recommendedAction": (
            "Ask for the specific grounds and evidence relied on. Escalate early to the Insurance "
            "Ombudsman if the insurer's reply is not satisfactory."
        ),
        "requiredDocuments": [
            "Complete original hospital records and bills",
            "Payment receipts and bank statements",
            "Insurer's investigation report, if shared",
        ],
        "appealStrategy": (
            "The admission and treatment are genuine and fully documented in the enclosed original records. "
            "The rejection does not identify specific evidence of fraud."
        ),
    },
}

UNKNOWN_CODE_FALLBACK = {
    "category": "Unknown / Unmapped Rejection Reason",
    "explanation": (
        "This rejection reason is not in the demo dictionary. Read the insurer's rejection letter, "
        "which must state the reason and the policy clause relied on, to decide whether to contest it."
    ),
    "resolution": "appeal",
    "appealPrior": 0.4,
    "recommendedAction": "Read the policy clause cited in the rejection letter, then decide whether to file a grievance.",
    "requiredDocuments": [],
    "appealStrategy": "",
}


def normalize_code(code: str) -> str:
    """"med nec", "Med_Nec" and "MED-NEC" all normalize to "MED-NEC"."""
    cleaned = re.sub(r"[\s_]+", "-", (code or "").strip().upper())
    return re.sub(r"-{2,}", "-", cleaned).strip("-")


def get_denial_info(code: str) -> dict:
    if not code:
        return {"code": None, "known": False, **UNKNOWN_CODE_FALLBACK}
    normalized = normalize_code(code)
    info = DENIAL_CODES.get(normalized)
    return {"code": normalized, "known": info is not None, **(info or UNKNOWN_CODE_FALLBACK)}
