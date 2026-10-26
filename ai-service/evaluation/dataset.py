"""
Hand-labelled evaluation set for the ClaimAssist AI pipeline.

Everything here is synthetic. Each case pairs an input (clinical note, EOB,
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
        "text": lambda: demo_file("clinical", "patient_clinical_notes.txt"),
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
        "text": lambda: demo_file("clinical", "elena_brooks_clinical_notes.txt"),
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
        "id": "demo-003-prior-auth-lumbar",
        "text": lambda: demo_file("clinical", "robert_chen_clinical_notes.txt"),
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
# 2. Claim / EOB parsing
# ---------------------------------------------------------------------------

CLAIM_FIELDS = ["claimId", "patientId", "payer", "procedure", "procedureCode", "denialCode", "amount", "dateOfService"]

CLAIM_CASES = [
    {
        "id": "demo-eob",
        "text": lambda: demo_file("claims", "denied_claim.txt"),
        "gold": {
            "claimId": "CLM-2026-001", "patientId": "PT-10045", "payer": "ABC Health Insurance",
            "procedure": "MRI Lumbar Spine", "procedureCode": "CPT 72148", "denialCode": "CO-50",
            "amount": 2400.0, "dateOfService": "2026-07-29",
        },
    },
    {
        "id": "us-date-format",
        "text": lambda: (
            "Payer: Northstar Health Plan\nClaim ID: CLM-2026-002\nPatient ID: PT-10046\n"
            "Procedure: MRI Cervical Spine\nProcedure Code: CPT 72141\nDenial Code: CO-50\n"
            "Billed Amount: $1,850.00\nDate of Service: 8/5/2026\n"
        ),
        "gold": {
            "claimId": "CLM-2026-002", "patientId": "PT-10046", "payer": "Northstar Health Plan",
            "procedure": "MRI Cervical Spine", "procedureCode": "CPT 72141", "denialCode": "CO-50",
            "amount": 1850.0, "dateOfService": "8/5/2026",
        },
    },
    {
        "id": "lowercase-labels",
        "text": lambda: (
            "claim id: CLM-2026-003\npatient id: PT-10047\npayer: Summit Care Insurance\n"
            "procedure: MRI Lumbar Spine\nprocedure code: CPT 72148\ndenial code: CO-197\n"
            "amount: 2650\ndate of service: 2026-08-20\n"
        ),
        "gold": {
            "claimId": "CLM-2026-003", "patientId": "PT-10047", "payer": "Summit Care Insurance",
            "procedure": "MRI Lumbar Spine", "procedureCode": "CPT 72148", "denialCode": "CO-197",
            "amount": 2650.0, "dateOfService": "2026-08-20",
        },
    },
    {
        # Hard: an unlabeled denial letter in prose. Regex needs "Label: value"
        # lines, so most fields are expected to be missed without an LLM.
        "id": "hard-prose-letter",
        "text": lambda: (
            "Dear Provider, we reviewed claim CLM-2026-009 for patient PT-10099 and the knee MRI "
            "billed at $1,975.00 on 2026-05-14. Summit Care Insurance has denied it under CO-16 "
            "because the referring provider was missing."
        ),
        "gold": {
            "claimId": "CLM-2026-009", "patientId": "PT-10099", "payer": "Summit Care Insurance",
            "procedure": "knee MRI", "procedureCode": None, "denialCode": "CO-16",
            "amount": 1975.0, "dateOfService": "2026-05-14",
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
    "abc-lumbar": ("ABC Health - MRI Medical Necessity Policy", "ABC Health Insurance", "abc_mri_policy.txt"),
    "northstar-cervical": ("Northstar Health - Cervical Spine MRI Policy", "Northstar Health Plan", "northstar_cervical_mri_policy.txt"),
    "summit-lumbar": ("Summit Care - Lumbar Spine MRI UM Policy", "Summit Care Insurance", "summit_lumbar_mri_policy.txt"),
}

RETRIEVAL_QUERIES = [
    ("abc-lumbar", "How long must symptoms last before a lumbar MRI is covered?", ["Section 4.2"]),
    ("abc-lumbar", "Which conservative treatments are accepted before imaging?", ["Section 4.3"]),
    ("abc-lumbar", "What if physical therapy did not help the patient?", ["Section 4.4"]),
    ("abc-lumbar", "What does the doctor need to write in the chart to justify the scan?", ["Section 4.5"]),
    ("abc-lumbar", "Is imaging after an acute injury covered by this policy?", ["Section 5"]),
    ("abc-lumbar", "What medical necessity requirements apply to MRI Lumbar Spine given a denial for Medical Necessity?",
     ["Section 4"]),
    ("northstar-cervical", "minimum duration of neck pain before cervical MRI", ["Section 3.1"]),
    ("northstar-cervical", "do NSAIDs count as conservative care", ["Section 3.2", "Section 2"]),
    ("northstar-cervical", "treatment did not improve pain or function", ["Section 3.3"]),
    ("northstar-cervical", "ordering physician rationale for imaging", ["Section 3.4"]),
    ("summit-lumbar", "Was authorization needed before the MRI was done?", ["Section 1"]),
    ("summit-lumbar", "How many weeks of back pain are required?", ["Section 2.1"]),
    ("summit-lumbar", "physical therapy requirement before advanced imaging", ["Section 2.2"]),
    ("summit-lumbar", "What medical necessity requirements apply to MRI Lumbar Spine given a denial for Precertification/authorization absent?",
     ["Section 1", "Section 2"]),
]


# ---------------------------------------------------------------------------
# 4. Requirement matching (policy requirement x clinical evidence)
# ---------------------------------------------------------------------------
# Gold status per requirement label for each demo case, as a reviewer
# would judge it from the note against that payer's policy.

MATCH_CASES = [
    {
        "id": "demo-001 vs ABC lumbar policy",
        "policy": "abc-lumbar",
        "notes": lambda: demo_file("clinical", "patient_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "MATCH",          # 8 weeks >= 6
            "conservative_treatment": "MATCH",
            "treatment_failure": "MATCH",
            "physician_documentation": "MATCH",
        },
    },
    {
        "id": "demo-002 vs Northstar cervical policy",
        "policy": "northstar-cervical",
        "notes": lambda: demo_file("clinical", "elena_brooks_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "PARTIAL",         # 3 weeks < 6
            # Policy needs 4+ weeks of PT (or home exercise) AND a drug trial;
            # only the NSAID trial is documented, so a reviewer says PARTIAL.
            "conservative_treatment": "PARTIAL",
            "treatment_failure": "PARTIAL",        # tried, outcome not documented
            "physician_documentation": "NOT_FOUND",
        },
    },
    {
        "id": "demo-003 vs Summit lumbar policy",
        "policy": "summit-lumbar",
        "notes": lambda: demo_file("clinical", "robert_chen_clinical_notes.txt"),
        "gold": {
            "symptom_duration": "PARTIAL",         # 6 weeks < 8
            "conservative_treatment": "MATCH",
            "treatment_failure": "MATCH",
            "physician_documentation": "MATCH",
        },
    },
]
