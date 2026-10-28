"""
AppealGenerator: assembles the final grievance / appeal letter to an Indian
health insurer's Grievance Redressal Officer.

Grounding strategy: this module first deterministically builds a fully
evidence-backed draft (every clinical/policy claim traceable to a citation,
missing evidence explicitly flagged as "Documentation not found in the
provided records."). Only that pre-grounded draft — never raw model
"creativity" — is what gets returned in mock mode, and it's also exactly
what's handed to a real LLM (via llm_provider) as the user_prompt, with a
system prompt that forbids adding any fact not already present. This is
the mechanism behind the "never invent clinical facts / policy sections /
citations" requirement in spec section 15.
"""

from datetime import date
from typing import Dict, Any, List

from app.services.llm_provider import get_llm_provider
from app.utils.currency import format_inr

DRAFT_LABEL = "AI-GENERATED DRAFT — REQUIRES HUMAN REVIEW"

SYSTEM_PROMPT = (
    "You are formatting a grievance letter contesting an Indian health insurance claim rejection. You MUST NOT add, "
    "infer, or embellish any clinical fact, policy section, test result, "
    "diagnosis, treatment detail, or citation that is not already explicitly "
    "present in the provided draft. You may only improve grammar, tone, and "
    "professional phrasing of the existing content. If a section says "
    "'Documentation not found in the provided records', you must preserve "
    "that statement exactly. Keep every citation bracket exactly as given."
)


def _evidence_line(item: Dict[str, Any]) -> str:
    evidence = item.get("patientEvidence") or "Documentation not found in the provided records."
    citation = f" [Clinical Note, Page {item['source']}]" if item.get("source") else ""
    return f"- {evidence}{citation}"


def build_appeal_draft(
    claim: Dict[str, Any],
    denial_info: Dict[str, Any],
    policy_sections: List[Dict[str, Any]],
    matched_requirements: List[Dict[str, Any]],
    appealability: Dict[str, Any],
) -> Dict[str, Any]:
    today = date.today().strftime("%d %B %Y")
    missing = [r for r in matched_requirements if r["status"] == "NOT_FOUND"]
    satisfied = [r for r in matched_requirements if r["status"] in ("MATCH", "PARTIAL")]

    seen_evidence_lines = []
    for r in satisfied:
        line = _evidence_line(r)
        if line not in seen_evidence_lines:
            seen_evidence_lines.append(line)
    clinical_justification_lines = seen_evidence_lines or ["Documentation not found in the provided records."]
    policy_justification_lines = [
        f"- {r['requirement']} [{policy_sections[0]['policyName'] if policy_sections else 'Policy'}, "
        f"{r['section']}, Page {r['page']}]"
        for r in matched_requirements
    ]
    evidence_mapping_lines = []
    for r in matched_requirements:
        evidence_mapping_lines.append(
            f"- Requirement: {r['requirement']}\n"
            f"  Status: {r['status']}"
            + (f" (confidence {r['confidence']}%)" if r['confidence'] else "")
            + f"\n  Evidence: {r.get('patientEvidence') or 'Documentation not found in the provided records.'}"
        )

    missing_lines = (
        [f"- {r['requirement']}" for r in missing]
        if missing
        else ["- None identified. All extracted policy requirements have supporting documentation."]
    )

    strategy = (denial_info.get("appealStrategy") or "").strip()
    basis_section = f"\nBASIS FOR APPEAL\n{strategy}\n" if strategy else ""

    payer = claim.get('payer') or 'the Insurer'
    letter = f"""{DRAFT_LABEL}

Date: {today}
To: The Grievance Redressal Officer, {payer}
Claim No.: {claim.get('claimId', 'N/A')}
Patient / Member ID: {claim.get('patientId', 'N/A')}
Hospital: {claim.get('provider', 'N/A')}
Claimed Amount: {format_inr(claim.get('amount'))}

Subject: Grievance against rejection of Claim No. {claim.get('claimId', 'N/A')} — request for review and settlement

Dear Sir/Madam,

We write to contest the rejection of the above claim for {claim.get('procedure', 'the treatment received')} \
(date of admission {claim.get('dateOfService', 'N/A')}), which was rejected under reason \
{denial_info.get('code', 'N/A')} ({denial_info.get('category', 'N/A')}).

SUMMARY OF REJECTION
{denial_info.get('explanation', 'The insurer did not state a specific reason.')}
{basis_section}
CLINICAL JUSTIFICATION
{chr(10).join(clinical_justification_lines)}

POLICY-BASED JUSTIFICATION
{chr(10).join(policy_justification_lines) if policy_justification_lines else '- No specific policy clauses were retrieved for this rejection reason.'}

EVIDENCE MAPPING (Policy condition → Status → Evidence)
{chr(10).join(evidence_mapping_lines)}

MISSING OR UNVERIFIED DOCUMENTATION
{chr(10).join(missing_lines)}

APPEALABILITY ASSESSMENT
This claim was scored {appealability['score']}% ({appealability['classification']}) based on policy \
condition satisfaction, clinical evidence strength, documentation completeness, and rejection-reason \
specificity. {appealability['disclaimer']}

REQUEST
Based on the clinical and policy evidence above, we request that {payer} review the rejection and \
settle the claim. If the rejection is upheld, we request a written reply stating the specific policy \
clause relied upon.

ESCALATION
If we do not receive a reply within the timeline prescribed by IRDAI, or the reply is not satisfactory, \
we intend to escalate this grievance through IRDAI's Bima Bharosa portal and, if needed, to the \
Insurance Ombudsman under the Insurance Ombudsman Rules, 2017.

DOCUMENTS ENCLOSED
- Discharge summary, indoor case papers and treating doctor's notes
- Investigation reports and itemised hospital bill
- Copy of the policy schedule and the clauses cited above
- Copy of the claim rejection letter

Yours faithfully,
Claims Desk, on behalf of {claim.get('provider', 'the treating hospital')}

---
{DRAFT_LABEL}. This letter was generated using AI-assisted analysis of the submitted claim, \
policy documents, and clinical notes. It does not constitute legal or medical advice and must \
be reviewed, edited as needed, and approved by authorised claims personnel before submission.
"""

    llm = get_llm_provider()
    final_text = llm.complete(SYSTEM_PROMPT, letter)

    return {
        "content": final_text,
        "label": DRAFT_LABEL,
        "citations": {
            "policySources": [
                {"label": f"{p['policyName']} — {p['section']}", "page": p["page"]}
                for p in policy_sections
            ],
            "clinicalSources": [
                {"label": "Clinical Note", "page": r["source"]}
                for r in matched_requirements if r.get("source")
            ],
        },
        "missingEvidence": [r["requirement"] for r in missing],
    }
