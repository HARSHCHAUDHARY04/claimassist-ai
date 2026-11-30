"""
Second-stage documents built from the same verified evidence as the appeal:

  * build_hindi_appeal()        — a Hindi copy of the grievance letter.
  * build_ombudsman_complaint() — a complaint to the Insurance Ombudsman under
    the Insurance Ombudsman Rules, 2017 (as amended in 2023), for when the
    insurer rejects the grievance, gives an unsatisfactory reply, or does not
    reply within one month.

Grounding works exactly as in appeal_generator.py: the documents are assembled
deterministically from the claim, the rejection analysis and the matched
requirements; quoted evidence and policy text stay in their original words.
An LLM, when configured, may only polish wording and must keep every fact,
figure and citation.
"""

from datetime import date, datetime, timedelta
from typing import Any, Dict, List, Optional

from app.services.llm_provider import get_llm_provider
from app.utils.currency import format_inr

DRAFT_LABEL_HI = "एआई द्वारा तैयार प्रारूप — मानवीय समीक्षा आवश्यक (AI-GENERATED DRAFT — REQUIRES HUMAN REVIEW)"
DRAFT_LABEL_EN = "AI-GENERATED DRAFT — REQUIRES HUMAN REVIEW"
OMBUDSMAN_LIMIT_INR = 50_00_000  # Rule 17 limit, raised from ₹30 lakh to ₹50 lakh in November 2023
REPLY_WAIT_DAYS = 30             # Rule 14(3): one month without a reply from the insurer
FILING_WINDOW_DAYS = 365         # Rule 14(3): within one year

STATUS_HI = {"MATCH": "पूरी तरह संतुष्ट", "PARTIAL": "आंशिक रूप से संतुष्ट", "NOT_FOUND": "अभिलेखों में नहीं मिला", "CONFLICT": "विरोधाभासी"}
NOT_FOUND_HI = "प्रस्तुत अभिलेखों में दस्तावेज़ नहीं मिला।"

POLISH_PROMPT = (
    "You are polishing a formal letter about an Indian health insurance claim. Improve grammar and "
    "phrasing only, in the letter's own language. Do NOT add, remove or change any fact, date, amount, "
    "policy section, clinical detail or citation bracket. Keep quoted English evidence exactly as given."
)


def _parse_date(value) -> Optional[date]:
    if not value:
        return None
    if isinstance(value, (date, datetime)):
        return value.date() if isinstance(value, datetime) else value
    text = str(value)[:10]
    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return datetime.strptime(text, fmt).date()
        except ValueError:
            continue
    return None


def _fmt(d: Optional[date]) -> str:
    return d.strftime("%d %B %Y") if d else "N/A"


def _polish(text: str) -> str:
    return get_llm_provider().complete(POLISH_PROMPT, text)


# ---------------------------------------------------------------------------
# Hindi copy of the grievance letter
# ---------------------------------------------------------------------------

def build_hindi_appeal(
    claim: Dict[str, Any],
    denial_info: Dict[str, Any],
    policy_sections: List[Dict[str, Any]],
    matched_requirements: List[Dict[str, Any]],
    appealability: Dict[str, Any],
) -> Dict[str, Any]:
    payer = claim.get("payer") or "बीमा कंपनी"
    claim_no = claim.get("claimId", "N/A")
    policy_name = policy_sections[0]["policyName"] if policy_sections else "पॉलिसी"

    evidence_lines = []
    for r in matched_requirements:
        if r["status"] in ("MATCH", "PARTIAL") and r.get("patientEvidence"):
            cite = f" [Clinical Note, Page {r['source']}]" if r.get("source") else ""
            line = f"- \"{r['patientEvidence']}\"{cite}"
            if line not in evidence_lines:
                evidence_lines.append(line)
    if not evidence_lines:
        evidence_lines = [f"- {NOT_FOUND_HI}"]

    mapping = []
    for i, r in enumerate(matched_requirements, 1):
        evidence = f'"{r["patientEvidence"]}"' if r.get("patientEvidence") else NOT_FOUND_HI
        confidence = f" (विश्वास स्तर {r['confidence']}%)" if r.get("confidence") else ""
        mapping.append(
            f'{i}. शर्त: "{r["requirement"]}" [{policy_name}, {r["section"]}, Page {r["page"]}]\n'
            f"   स्थिति: {STATUS_HI.get(r['status'], r['status'])}{confidence}\n"
            f"   साक्ष्य: {evidence}"
        )

    missing = [r for r in matched_requirements if r["status"] == "NOT_FOUND"]
    missing_lines = [f"- \"{r['requirement']}\"" for r in missing] or ["- कोई नहीं। पॉलिसी की सभी निकाली गई शर्तों के लिए सहायक दस्तावेज़ उपलब्ध हैं।"]

    score = appealability.get("score")
    band = {"Strong": "मज़बूत", "Moderate": "मध्यम", "Weak": "कमज़ोर", "Insufficient Evidence": "अपर्याप्त साक्ष्य"}.get(
        appealability.get("classification"), appealability.get("classification", ""))

    letter = f"""{DRAFT_LABEL_HI}

दिनांक: {date.today().strftime('%d-%m-%Y')}
सेवा में: शिकायत निवारण अधिकारी (Grievance Redressal Officer), {payer}
दावा संख्या: {claim_no}
रोगी / सदस्य आईडी: {claim.get('patientId', 'N/A')}
अस्पताल: {claim.get('provider', 'N/A')}
दावा राशि: {format_inr(claim.get('amount'))}

विषय: दावा संख्या {claim_no} की अस्वीकृति के विरुद्ध शिकायत — पुनर्विचार एवं निपटान हेतु अनुरोध

महोदय/महोदया,

हम उपर्युक्त दावे की अस्वीकृति पर आपत्ति दर्ज करना चाहते हैं। यह दावा "{claim.get('procedure', 'उपचार')}" \
(भर्ती दिनांक {claim.get('dateOfService', 'N/A')}) के लिए था, जिसे अस्वीकृति कोड {denial_info.get('code', 'N/A')} \
("{denial_info.get('category', 'N/A')}") के अंतर्गत अस्वीकार किया गया।

नैदानिक (चिकित्सकीय) औचित्य
उपचार करने वाले चिकित्सक के अभिलेखों में निम्नलिखित दर्ज है (मूल अभिलेख से अंग्रेज़ी में उद्धृत):
{chr(10).join(evidence_lines)}

पॉलिसी की शर्तें और साक्ष्य
{chr(10).join(mapping) if mapping else '- इस अस्वीकृति कारण के लिए पॉलिसी की कोई विशिष्ट धारा प्राप्त नहीं हुई।'}

अनुपलब्ध या असत्यापित दस्तावेज़
{chr(10).join(missing_lines)}

अपील-योग्यता आकलन
पॉलिसी शर्तों की पूर्ति, नैदानिक साक्ष्य की मज़बूती, दस्तावेज़ों की पूर्णता और अस्वीकृति कारण की स्पष्टता के आधार पर \
इस दावे का स्कोर {score}% ({band}) है। यह स्कोर स्वीकृति की संभावना की गारंटी नहीं है।

अनुरोध
उपर्युक्त नैदानिक एवं पॉलिसी साक्ष्य के आधार पर हम {payer} से अनुरोध करते हैं कि अस्वीकृति पर पुनर्विचार करते हुए \
दावे का निपटान किया जाए। यदि अस्वीकृति बनाए रखी जाती है, तो कृपया लिखित उत्तर में वह विशिष्ट पॉलिसी धारा बताएँ \
जिस पर निर्णय आधारित है।

आगे की कार्यवाही
यदि IRDAI द्वारा निर्धारित समय-सीमा में उत्तर प्राप्त नहीं होता या उत्तर संतोषजनक नहीं होता, तो हम यह शिकायत \
IRDAI के बीमा भरोसा पोर्टल पर तथा आवश्यकता होने पर बीमा लोकपाल नियम, 2017 के अंतर्गत बीमा लोकपाल के समक्ष ले जाएँगे।

संलग्न दस्तावेज़
- डिस्चार्ज सारांश, इनडोर केस पेपर और उपचार करने वाले चिकित्सक के नोट्स
- जाँच रिपोर्ट और मदवार अस्पताल बिल
- पॉलिसी शेड्यूल की प्रति और ऊपर उद्धृत धाराएँ
- दावा अस्वीकृति पत्र की प्रति

भवदीय,
दावा विभाग, {claim.get('provider', 'उपचार करने वाले अस्पताल')} की ओर से

---
{DRAFT_LABEL_HI}। यह पत्र एआई-सहायित विश्लेषण से तैयार किया गया है और कानूनी या चिकित्सकीय सलाह नहीं है। \
अंग्रेज़ी संस्करण ही मूल पत्र है; भेजने से पहले अधिकृत कर्मचारी द्वारा इसकी समीक्षा और अनुमोदन आवश्यक है।
"""
    return {"language": "hi", "label": DRAFT_LABEL_HI, "content": _polish(letter)}


# ---------------------------------------------------------------------------
# Insurance Ombudsman complaint
# ---------------------------------------------------------------------------

def ombudsman_eligibility(claim: Dict[str, Any], grievance: Dict[str, Any], today: Optional[date] = None) -> Dict[str, Any]:
    """Checks the Rule 14(3) / Rule 17 conditions on the dates and amounts we hold."""
    today = today or date.today()
    submitted = _parse_date(grievance.get("submittedAt"))
    decided = _parse_date(grievance.get("outcomeRecordedAt"))
    outcome = grievance.get("outcome")
    amount = float(claim.get("amount") or 0)
    reasons, ok = [], True

    if not submitted:
        return {"eligible": False, "reasons": ["The grievance has not been marked as submitted to the insurer yet."],
                "trigger": None, "filingDeadline": None}

    if outcome in ("LOST", "PARTIAL"):
        trigger = "rejected" if outcome == "LOST" else "partly allowed"
        start = decided or submitted
    elif today >= submitted + timedelta(days=REPLY_WAIT_DAYS):
        trigger, start = "no reply within one month", submitted + timedelta(days=REPLY_WAIT_DAYS)
    else:
        ok = False
        trigger, start = None, None
        wait = (submitted + timedelta(days=REPLY_WAIT_DAYS) - today).days
        reasons.append(f"The insurer still has {wait} day(s) of the one-month reply period (Rule 14(3)).")

    deadline = (start + timedelta(days=FILING_WINDOW_DAYS)) if start else None
    if deadline and today > deadline:
        ok = False
        reasons.append(f"The one-year filing window closed on {_fmt(deadline)} (Rule 14(3)).")
    if amount > OMBUDSMAN_LIMIT_INR:
        ok = False
        reasons.append(f"The amount claimed ({format_inr(amount)}) exceeds the Ombudsman's ₹50 lakh limit — consider the Consumer Commission.")
    if outcome == "WON":
        ok = False
        reasons.append("The insurer has already settled the claim in full.")
    return {"eligible": ok, "reasons": reasons, "trigger": trigger,
            "filingDeadline": deadline.isoformat() if deadline else None}


def build_ombudsman_complaint(
    claim: Dict[str, Any],
    denial_info: Dict[str, Any],
    policy_sections: List[Dict[str, Any]],
    matched_requirements: List[Dict[str, Any]],
    appealability: Dict[str, Any],
    grievance: Dict[str, Any],
) -> Dict[str, Any]:
    elig = ombudsman_eligibility(claim, grievance)
    payer = claim.get("payer") or "the Insurer"
    claim_no = claim.get("claimId", "N/A")
    submitted = _parse_date(grievance.get("submittedAt"))
    recovered = grievance.get("recoveredAmount") or 0
    amount = float(claim.get("amount") or 0)
    relief = max(amount - float(recovered or 0), 0)
    policy_name = policy_sections[0]["policyName"] if policy_sections else "the policy"

    if grievance.get("outcome") == "LOST":
        insurer_response = f"The insurer upheld the rejection{(' on ' + _fmt(_parse_date(grievance.get('outcomeRecordedAt')))) if grievance.get('outcomeRecordedAt') else ''}."
    elif grievance.get("outcome") == "PARTIAL":
        insurer_response = (f"The insurer allowed the claim only in part, paying {format_inr(recovered)} of {format_inr(amount)}"
                            f"{(' on ' + _fmt(_parse_date(grievance.get('outcomeRecordedAt')))) if grievance.get('outcomeRecordedAt') else ''}.")
    else:
        insurer_response = "No reply has been received from the insurer within one month of the grievance."

    grounds = []
    for r in matched_requirements:
        if r["status"] in ("MATCH", "PARTIAL"):
            ev = r.get("patientEvidence") or "Documentation not found in the provided records."
            cite = f" [Clinical Note, Page {r['source']}]" if r.get("source") else ""
            grounds.append(f"- {policy_name}, {r['section']} (Page {r['page']}) requires: \"{r['requirement']}\". "
                           f"Status: {r['status']}. Evidence: {ev}{cite}")
    missing = [r["requirement"] for r in matched_requirements if r["status"] == "NOT_FOUND"]

    notes = grievance.get("outcomeNotes")
    letter = f"""{DRAFT_LABEL_EN}

To,
The Insurance Ombudsman
Office of the Insurance Ombudsman, [city having jurisdiction over the complainant / insurer's branch]
(Complaint may also be registered online through the Council for Insurance Ombudsmen portal, cioins.co.in)

Date: {date.today().strftime('%d %B %Y')}

Subject: Complaint under Rule 14 of the Insurance Ombudsman Rules, 2017 against {payer} — rejection of health insurance Claim No. {claim_no}

1. Complainant
   Name: [Policyholder / insured person's name]   Patient / Member ID: {claim.get('patientId', 'N/A')}
   Patient: {claim.get('patientName', 'N/A')}
   Address and contact: [to be completed]
   Treating hospital: {claim.get('provider', 'N/A')}

2. Insurer
   {payer}
   Policy No.: [as per policy schedule]   Claim No.: {claim_no}

3. Nature of complaint
   Repudiation of a health insurance claim — rejection code {denial_info.get('code', 'N/A')} ({denial_info.get('category', 'N/A')}).
   Treatment: {claim.get('procedure', 'N/A')}, admitted on {claim.get('dateOfService', 'N/A')}.
   Amount claimed: {format_inr(amount)}

4. Representation to the insurer (Rule 14(3))
   A written grievance was submitted to the insurer's Grievance Redressal Officer on {_fmt(submitted)}.
   {insurer_response}
   {('Notes: ' + notes) if notes else ''}

5. Grounds of complaint
   The rejection is not consistent with the insurer's own policy conditions, which the clinical records satisfy:
{chr(10).join('   ' + g for g in grounds) if grounds else '   - Documentation not found in the provided records.'}
{('   Requirements for which documentation was not found: ' + '; '.join(missing)) if missing else ''}

6. Relief sought
   Direction to the insurer to settle the claim for {format_inr(relief)}{' (balance after the partial payment)' if recovered else ''}, \
together with interest as applicable under IRDAI regulations for delayed settlement.

7. Declarations (Rule 14)
   - The complaint is made within one year of the insurer's rejection / the expiry of one month from the grievance.
   - The amount of compensation sought does not exceed ₹50 lakh.
   - The same matter is not pending before, and has not been decided by, any court, consumer forum or arbitrator.

8. Documents enclosed
   - Copy of the grievance to the insurer and its acknowledgement
   - Insurer's rejection / final reply (if received)
   - Claim rejection letter, policy schedule and the clauses cited above
   - Discharge summary, case papers, treating doctor's notes, investigation reports and hospital bill

Signature of complainant: ____________________

---
{DRAFT_LABEL_EN}. Prepared from the claim's verified analysis to assist the complainant. It is not legal advice; \
the complainant must check every detail, complete the bracketed fields and sign before filing.
"""
    return {"label": DRAFT_LABEL_EN, "content": _polish(letter), "eligibility": elig}
