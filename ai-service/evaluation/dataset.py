"""
Hand-labelled evaluation set for the ClaimAssist AI pipeline.

Everything here is synthetic. Each case pairs an input (clinical note, rejection letter,
or policy + query) with the answer a careful human reviewer would give, so
evaluate.py can measure how often the pipeline agrees.

Some cases are deliberately hard (word numbers, months, unusual phrasing,
negations) so the numbers show where the rule-based extractors break, not
just where they work.
"""

import os

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
DEMO_DIR = os.path.join(REPO_ROOT, "data", "demo")


def demo_file(*parts: str) -> str:
    with open(os.path.join(DEMO_DIR, *parts), encoding="utf-8") as f:
        return f.read()


# ---------------------------------------------------------------------------
# 1. Clinical evidence extraction
# ---------------------------------------------------------------------------
# Gold fields:
#   duration_weeks          symptom duration in weeks (None = not documented)
#   conservative_treatment  set of treatment labels the extractor uses
#   treatment_failed        True if the note says conservative care failed
#   physician_recommendation True if a physician recommends the service in
#                            the note (an order with no stated rationale is not enough)
#   symptoms                set of symptom keywords that appear in the note

CLINICAL_CASES = [
    {
        "id": "demo-001-strong-lumbar",
        "text": lambda: demo_file("clinical", "rajesh_kumar_clinical_notes.txt"),
        "gold": {
            "duration_weeks": 8,
            "conservative_treatment": {"physical therapy", "NSAID medication", "home exercise program"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"lower back pain", "radiculopathy"},
        },
    },
    {
        "id": "demo-002-weak-cervical",
        "text": lambda: demo_file("clinical", "sunita_sharma_clinical_notes.txt"),
        "gold": {
            "duration_weeks": 3,
            "conservative_treatment": {"NSAID medication"},
            "treatment_failed": False,
            "physician_recommendation": False,
            # "No trauma, fever, or weakness reported" is a negation: no weakness.
            "symptoms": {"neck pain", "tingling", "radiculopathy"},
        },
    },
    {
        "id": "demo-003-preauth-lumbar",
        "text": lambda: demo_file("clinical", "arjun_mehta_clinical_notes.txt"),
        "gold": {
            "duration_weeks": 6,
            "conservative_treatment": {"physical therapy"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"low back pain", "sciatica", "radiculopathy"},
        },
    },
    {
        "id": "months-and-word-numbers",
        "text": lambda: (
            "Patient reports low back pain for 3 months. She completed eight weeks of physical therapy "
            "and a home exercise program. Pain had no significant improvement. "
            "Physician recommends MRI lumbar spine."
        ),
        "gold": {
            "duration_weeks": 13,
            "conservative_treatment": {"physical therapy", "home exercise program"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"low back pain"},
        },
    },
    {
        "id": "days-duration-nsaids",
        "text": lambda: (
            "Lower back pain for 50 days with numbness in the left foot. "
            "NSAIDs (meloxicam) for four weeks were unsuccessful. "
            "Dr. Lee recommends lumbar MRI to rule out disc herniation."
        ),
        "gold": {
            "duration_weeks": 7,
            "conservative_treatment": {"NSAID medication"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"lower back pain", "numbness"},
        },
    },
    {
        "id": "nothing-documented",
        "text": lambda: (
            "Patient seen for annual wellness visit. Blood pressure 122/78. "
            "No complaints today. Follow up in one year."
        ),
        "gold": {
            "duration_weeks": None,
            "conservative_treatment": set(),
            "treatment_failed": False,
            "physician_recommendation": False,
            "symptoms": set(),
        },
    },
    {
        "id": "pt-only-no-outcome",
        "text": lambda: (
            "Neck pain for 10 weeks. Six weeks of physical therapy completed in July. "
            "Outcome to be reviewed at next visit."
        ),
        "gold": {
            "duration_weeks": 10,
            "conservative_treatment": {"physical therapy"},
            "treatment_failed": False,
            "physician_recommendation": False,
            "symptoms": {"neck pain"},
        },
    },
    {
        # Hard: no "for N weeks" phrasing and a "PT" abbreviation. The regex
        # extractor is expected to miss these; a live LLM quote-locator is
        # what would recover them.
        "id": "hard-informal-phrasing",
        "text": lambda: (
            "Sciatica since early June (about 9 wks). Did PT x 8 sessions without relief. "
            "Plan: order MRI L-spine."
        ),
        "gold": {
            "duration_weeks": 9,
            "conservative_treatment": {"physical therapy"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"sciatica"},
        },
    },
    {
        # Hard: negated failure ("not failed") should not count as failure.
        "id": "hard-negation",
        "text": lambda: (
            "Low back pain for 7 weeks. Four weeks of physical therapy so far; therapy has not failed "
            "and the patient is improving. Physician recommends continuing therapy."
        ),
        "gold": {
            "duration_weeks": 7,
            "conservative_treatment": {"physical therapy"},
            "treatment_failed": False,
            "physician_recommendation": True,
            "symptoms": {"low back pain"},
        },
    },
    {
        "id": "severe-radiculopathy-with-exercise",
        "text": lambda: (
            "Severe radiculopathy with weakness in the right leg, persisted for 12 weeks. "
            "Home exercise program daily since May. Minimal improvement reported. "
            "Physician recommends MRI and spine surgery consult."
        ),
        "gold": {
            "duration_weeks": 12,
            "conservative_treatment": {"home exercise program"},
            "treatment_failed": True,
            "physician_recommendation": True,
            "symptoms": {"radiculopathy", "weakness"},
        },
    },
]


# ---------------------------------------------------------------------------
# 2. Claim rejection-letter parsing
# ---------------------------------------------------------------------------

CLAIM_FIELDS = ["claimId", "patientId", "payer", "procedure", "procedureCode", "denialCode", "amount", "dateOfService"]

CLAIM_CASES = [
    {
        "id": "demo-rejection-letter",
        "text": lambda: demo_file("claims", "denied_claim.txt"),
        "gold": {
            "claimId": "CLM-2026-001", "patientId": "PT-10045", "payer": "Bharat Suraksha Health Insurance Ltd.",
            "procedure": "Lumbar Microdiscectomy (L4-L5)", "procedureCode": "PKG SPN-0412", "denialCode": "MED-NEC",
            "amount": 245000.0, "dateOfService": "2026-07-29",
        },
    },
    {
        # Day-first dates and lakh-style digit grouping, normalised by the parser.
        "id": "indian-date-and-amount-format",
        "text": lambda: (
            "Insurer: Navjeevan Health Insurance Co. Ltd.\nClaim No: CLM-2026-002\nPatient ID: PT-10046\n"
            "Procedure: In-patient management - Cervical Radiculopathy\nPackage Code: PKG MED-0217\n"
            "Rejection Code: MED-NEC\nClaimed Amount: Rs. 68,500.00\nDate of Admission: 5/8/2026\n"
        ),
        "gold": {
            "claimId": "CLM-2026-002", "patientId": "PT-10046", "payer": "Navjeevan Health Insurance Co. Ltd.",
            "procedure": "In-patient management - Cervical Radiculopathy", "procedureCode": "PKG MED-0217",
            "denialCode": "MED-NEC", "amount": 68500.0, "dateOfService": "2026-08-05",
        },
    },
    {
        "id": "lowercase-labels",
        "text": lambda: (
            "claim no: CLM-2026-003\npatient id: PT-10047\ninsurer: Sahyog General Insurance Ltd.\n"
            "procedure: Lumbar Microdiscectomy (L5-S1)\npackage code: PKG SPN-0413\nrejection code: CASHLESS-DENIED\n"
            "amount: 285000\ndate of admission: 2026-08-20\n"
        ),
        "gold": {
            "claimId": "CLM-2026-003", "patientId": "PT-10047", "payer": "Sahyog General Insurance Ltd.",
            "procedure": "Lumbar Microdiscectomy (L5-S1)", "procedureCode": "PKG SPN-0413", "denialCode": "CASHLESS-DENIED",
            "amount": 285000.0, "dateOfService": "2026-08-20",
        },
    },
    {
        # Hard: an unlabeled rejection letter in prose. Regex needs "Label: value"
        # lines, so most fields are expected to be missed without an LLM.
        "id": "hard-prose-letter",
        "text": lambda: (
            "Dear Sir/Madam, we reviewed claim CLM-2026-009 for patient PT-10099 and the knee arthroscopy "
            "billed at ₹1,97,500 on 2026-05-14. Sahyog General Insurance Ltd. has rejected it under "
            "DOCS-INCOMPLETE because the final bill was not submitted."
        ),
        "gold": {
            "claimId": "CLM-2026-009", "patientId": "PT-10099", "payer": "Sahyog General Insurance Ltd.",
            "procedure": "knee arthroscopy", "procedureCode": None, "denialCode": "DOCS-INCOMPLETE",
            "amount": 197500.0, "dateOfService": "2026-05-14",
        },
    },
]


# ---------------------------------------------------------------------------
# 3. Policy retrieval (RAG)
# ---------------------------------------------------------------------------
# For each query, `relevant` lists the section headings (prefix match) a
# reviewer would want retrieved. A result counts as a hit if its section
# starts with any relevant prefix.

POLICIES = {
    "bharat-lumbar": ("Bharat Suraksha - Lumbar Disc Surgery Guideline", "Bharat Suraksha Health Insurance Ltd.",
                      "bharat_suraksha_spine_surgery_policy.txt"),
    "navjeevan-cervical": ("Navjeevan Health - Cervical Radiculopathy Admission Guideline",
                           "Navjeevan Health Insurance Co. Ltd.", "navjeevan_cervical_admission_policy.txt"),
    "sahyog-lumbar": ("Sahyog General - Lumbar Spine Surgery Pre-Authorisation Guideline",
                      "Sahyog General Insurance Ltd.", "sahyog_lumbar_surgery_preauth_policy.txt"),
}

RETRIEVAL_QUERIES = [
    ("bharat-lumbar", "How long must symptoms last before lumbar disc surgery is covered?", ["Section 4.2"]),
    ("bharat-lumbar", "Which conservative treatments are accepted before surgery?", ["Section 4.3"]),
    ("bharat-lumbar", "What if physiotherapy did not help the patient?", ["Section 4.4"]),
    ("bharat-lumbar", "What does the doctor need to write in the case papers to justify surgery?", ["Section 4.5"]),
    ("bharat-lumbar", "Is spine surgery after an accident covered by this guideline?", ["Section 5"]),
    ("bharat-lumbar", "What medical necessity requirements apply to Lumbar Microdiscectomy given a rejection for "
                      "Surgery not medically necessary?", ["Section 4"]),
    ("navjeevan-cervical", "minimum duration of neck pain before admission", ["Section 3.1"]),
    ("navjeevan-cervical", "do NSAIDs count as conservative care", ["Section 3.2", "Section 2"]),
    ("navjeevan-cervical", "treatment did not improve pain or function", ["Section 3.3"]),
    ("navjeevan-cervical", "treating doctor rationale for admission", ["Section 3.4"]),
    ("sahyog-lumbar", "Was pre-authorisation needed before the surgery?", ["Section 1"]),
    ("sahyog-lumbar", "How many weeks of back pain are required?", ["Section 2.1"]),
    ("sahyog-lumbar", "physiotherapy requirement before surgery", ["Section 2.2"]),
    ("sahyog-lumbar", "What medical necessity requirements apply to Lumbar Microdiscectomy given a rejection for "
                      "Cashless pre-authorisation not approved before admission?", ["Section 1", "Section 2"]),
]


# ---------------------------------------------------------------------------
# 4. Requirement matching (policy requirement x clinical evidence)
# ---------------------------------------------------------------------------
# Gold status per requirement label for each demo case, as a reviewer
# would judge it from the note against that insurer's guideline.

MATCH_CASES = [
    {
        "id": "demo-001 vs Bharat Suraksha lumbar guideline",
        "policy": "bharat-lumbar",
        "notes": lambda: demo_file("clinical", "rajesh_kumar_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "MATCH",          # 8 weeks >= 6
            "conservative_treatment": "MATCH",
            "treatment_failure": "MATCH",
            "physician_documentation": "MATCH",
        },
    },
    {
        "id": "demo-002 vs Navjeevan cervical guideline",
        "policy": "navjeevan-cervical",
        "notes": lambda: demo_file("clinical", "sunita_sharma_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "PARTIAL",         # 3 weeks < 6
            # Guideline needs 4+ weeks of physiotherapy (or home exercise) AND a drug trial;
            # only the NSAID trial is documented, so a reviewer says PARTIAL.
            "conservative_treatment": "PARTIAL",
            "treatment_failure": "PARTIAL",        # tried, outcome not documented
            "physician_documentation": "NOT_FOUND",
        },
    },
    {
        "id": "demo-003 vs Sahyog lumbar guideline",
        "policy": "sahyog-lumbar",
        "notes": lambda: demo_file("clinical", "arjun_mehta_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "PARTIAL",         # 6 weeks < 8
            "conservative_treatment": "MATCH",
            "treatment_failure": "MATCH",
            "physician_documentation": "MATCH",
        },
    },
]
