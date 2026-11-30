"""
Extended evaluation set: 4 specialities (spine, orthopaedics, cardiology, maternity).

Everything is synthetic. Notes are generated from phrasing templates with a fixed
seed, so the set is reproducible; the gold labels come from the facts each note
was built from (what a reviewer would read in it), NOT from what the extractor
can find. Several templates are deliberately phrased in ways the rule-based
extractor is not written for ("pain started about 5 weeks ago", "PT x8 sessions",
"Pre-auth ID ..."), so the numbers show real misses.

Together with evaluation/dataset.py this gives 51 clinical notes, 12 rejection
letters, 46 retrieval queries over 6 policies and 12 end-to-end matching cases.
"""

import random

from evaluation.dataset import demo_file

# ---------------------------------------------------------------------------
# Policies (3 new, plus the 3 demo spine guidelines)
# ---------------------------------------------------------------------------

CARDIAC_POLICY = """--- PAGE 1 ---
SECTION 1 — PURPOSE
This guideline sets out when Kaveri Health covers percutaneous transluminal coronary angioplasty (PTCA) with stenting.

SECTION 2 — PRE-AUTHORISATION AND INTIMATION
2.1 Planned admission
Cashless pre-authorisation must be obtained before a planned PTCA admission.
2.2 Emergency admission
For an emergency admission the insured or the hospital must intimate the insurer within 24 hours of admission.
--- PAGE 2 ---
SECTION 3 — CLINICAL CRITERIA
3.1 Investigations
A coronary angiography report showing significant stenosis must be on file, together with an ECG and cardiac enzyme results.
3.2 Treating doctor's documentation
The treating cardiologist must document the clinical rationale for intervention in the case papers.

SECTION 4 — ROOM RENT
4.1 Room rent limit
Room rent is payable up to Rs. 5,000 per day; associated charges are reduced proportionately when a higher room category is chosen.

SECTION 5 — EXCLUSIONS
Treatment for cardiac conditions within the first 24 months of cover is excluded unless the condition was disclosed in the proposal form.
"""

ORTHO_POLICY = """--- PAGE 1 ---
SECTION 1 — PURPOSE
This guideline describes when Bharat Suraksha covers total knee replacement (TKR) for osteoarthritis.

SECTION 2 — MEDICAL NECESSITY
2.1 Duration of symptoms
Knee pain must have persisted for at least twelve (12) weeks before surgery is planned.
2.2 Conservative treatment
The insured person must have completed at least six (6) weeks of physiotherapy together with a trial of NSAIDs or other pharmacologic therapy.
2.3 Response to treatment
The records must show that conservative treatment failed to produce meaningful improvement in pain or function.
--- PAGE 2 ---
2.4 Investigations
Weight-bearing X-ray of the knee showing advanced joint-space narrowing must be on file.
2.5 Surgeon's documentation
The treating orthopaedic surgeon must document the clinical rationale for joint replacement.

SECTION 3 — PRE-EXISTING DISEASE
Osteoarthritis present before the policy start date is covered only if it was disclosed in the proposal form and the waiting period has been served.
"""

MATERNITY_POLICY = """--- PAGE 1 ---
SECTION 1 — PURPOSE
This guideline covers caesarean delivery (LSCS) under the Navjeevan maternity benefit.

SECTION 2 — CLINICAL CRITERIA
2.1 Investigations
An obstetric ultrasound report documenting the indication for caesarean section must be on file.
2.2 Obstetrician's documentation
The treating obstetrician must document the clinical rationale for caesarean rather than vaginal delivery.

SECTION 3 — ADMISSION
3.1 Pre-authorisation
Cashless pre-authorisation must be obtained for a planned caesarean admission; emergency admissions must be intimated within 24 hours.
--- PAGE 2 ---
3.2 Room rent
Room rent is payable up to Rs. 4,000 per day for the maternity benefit.

SECTION 4 — WAITING PERIOD
Maternity expenses are payable only after 24 months of continuous coverage.
"""

POLICIES = {
    "bharat-lumbar": ("Bharat Suraksha - Lumbar Disc Surgery Guideline", "Bharat Suraksha Health Insurance Ltd.",
                      lambda: demo_file("policies", "bharat_suraksha_spine_surgery_policy.txt")),
    "navjeevan-cervical": ("Navjeevan Health - Cervical Radiculopathy Admission Guideline", "Navjeevan Health Insurance Co. Ltd.",
                           lambda: demo_file("policies", "navjeevan_cervical_admission_policy.txt")),
    "sahyog-lumbar": ("Sahyog General - Lumbar Spine Surgery Pre-Authorisation Guideline", "Sahyog General Insurance Ltd.",
                      lambda: demo_file("policies", "sahyog_lumbar_surgery_preauth_policy.txt")),
    "kaveri-cardiac": ("Kaveri Health - Coronary Angioplasty Guideline", "Kaveri Health Insurance Co. Ltd.", lambda: CARDIAC_POLICY),
    "bharat-knee": ("Bharat Suraksha - Total Knee Replacement Guideline", "Bharat Suraksha Health Insurance Ltd.", lambda: ORTHO_POLICY),
    "navjeevan-maternity": ("Navjeevan Health - Caesarean Delivery Guideline", "Navjeevan Health Insurance Co. Ltd.", lambda: MATERNITY_POLICY),
}

# (policy, query, relevant section prefixes). Written as a billing clerk would ask,
# not copied from the section text.
RETRIEVAL_QUERIES = [
    ("kaveri-cardiac", "Does angioplasty need approval before admission?", ["Section 2.1"]),
    ("kaveri-cardiac", "patient came in through casualty at night, how soon must the insurer be told", ["Section 2.2"]),
    ("kaveri-cardiac", "which reports are needed for a stent claim", ["Section 3.1"]),
    ("kaveri-cardiac", "what should the cardiologist write in the file", ["Section 3.2"]),
    ("kaveri-cardiac", "patient stayed in a deluxe room, will the bill be cut", ["Section 4"]),
    ("kaveri-cardiac", "heart disease in the first two years of the policy", ["Section 5"]),
    ("kaveri-cardiac", "What medical necessity requirements apply to Coronary Angioplasty given a rejection for Hospitalisation not medically necessary?", ["Section 3"]),
    ("bharat-knee", "how long must knee pain last before replacement", ["Section 2.1"]),
    ("bharat-knee", "is physiotherapy required before TKR", ["Section 2.2"]),
    ("bharat-knee", "physio did not help, what has to be shown", ["Section 2.3"]),
    ("bharat-knee", "which x-ray findings are needed", ["Section 2.4"]),
    ("bharat-knee", "surgeon's notes for joint replacement", ["Section 2.5"]),
    ("bharat-knee", "arthritis that existed before the policy was bought", ["Section 3"]),
    ("bharat-knee", "What medical necessity requirements apply to Total Knee Replacement given a rejection for Pre-existing disease not disclosed?", ["Section 3"]),
    ("navjeevan-maternity", "scan report needed for c-section", ["Section 2.1"]),
    ("navjeevan-maternity", "why caesarean instead of normal delivery, what must the doctor record", ["Section 2.2"]),
    ("navjeevan-maternity", "cashless approval for planned LSCS", ["Section 3.1"]),
    ("navjeevan-maternity", "room charges limit for maternity", ["Section 3.2"]),
    ("navjeevan-maternity", "how long must the policy run before delivery is covered", ["Section 4"]),
    ("navjeevan-maternity", "emergency delivery at night, intimation deadline", ["Section 3.1"]),
    ("bharat-lumbar", "minimum weeks of back pain for disc surgery", ["Section 4.2"]),
    ("bharat-lumbar", "do painkillers and exercises count as conservative care", ["Section 4.3"]),
    ("bharat-lumbar", "patient still in pain after therapy", ["Section 4.4"]),
    ("bharat-lumbar", "MRI findings required", ["Section 4"]),
    ("navjeevan-cervical", "neck pain since how long before admission", ["Section 3.1"]),
    ("navjeevan-cervical", "is a home exercise plan enough", ["Section 3.2", "Section 2"]),
    ("navjeevan-cervical", "doctor's justification for in-patient care", ["Section 3.4"]),
    ("navjeevan-cervical", "therapy gave no relief", ["Section 3.3"]),
    ("sahyog-lumbar", "do we need TPA approval before spine surgery", ["Section 1"]),
    ("sahyog-lumbar", "how much physio before lumbar surgery", ["Section 2.2"]),
    ("sahyog-lumbar", "minimum duration of low back pain", ["Section 2.1"]),
    ("sahyog-lumbar", "what must the surgeon document", ["Section 2"]),
]

# ---------------------------------------------------------------------------
# Clinical notes — generated from phrasing templates (seeded)
# ---------------------------------------------------------------------------
# Gold keys: duration_weeks, conservative_treatment (set), treatment_failed,
# physician_recommendation, symptoms (set, only words in the extractor's
# vocabulary that the note states — None for specialities where symptom
# vocabulary isn't evaluated), investigations (set), pre_authorisation (str|None),
# emergency_admission, room_category (str|None), room_rent_per_day (int|None),
# ped_disclosed.

SPECIALITY = {
    "spine": {"symptoms": ["lower back pain", "radiculopathy", "numbness", "sciatica", "weakness", "tingling"],
              "procedure": "lumbar microdiscectomy", "imaging": ("MRI lumbar spine shows L4-L5 disc herniation", "MRI")},
    "ortho": {"symptoms": None, "procedure": "total knee replacement",
              "imaging": ("X-ray right knee shows grade IV osteoarthritis with joint-space loss", "X-ray")},
    "cardiac": {"symptoms": None, "procedure": "PTCA with stenting to the LAD",
                "imaging": ("Coronary angiography showed 90% stenosis of the LAD", "angiography")},
    "maternity": {"symptoms": None, "procedure": "elective caesarean section",
                  "imaging": ("USG at 37 weeks showed breech presentation", "ultrasound")},
}

_WORDS = {2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 8: "eight", 10: "ten", 12: "twelve"}


def _duration(rng, spec):
    """returns (sentence, gold_weeks)"""
    if spec in ("cardiac", "maternity"):
        return "", None
    n = rng.choice([3, 4, 6, 8, 10, 12, 16])
    style = rng.choice(["for", "persisted_months", "x", "ago", "none"])
    pain = "Knee pain" if spec == "ortho" else "Low back pain"
    if style == "for":
        return f"{pain} reported for {n} weeks.", n
    if style == "persisted_months":
        m = rng.choice([2, 3, 4])
        return f"Symptoms have persisted for {m} months.", round(m * 4.345)
    if style == "x":
        return f"{pain} x {n} weeks, worse on walking.", n
    if style == "ago":
        return f"{pain} started about {n} weeks ago.", n          # not in the extractor's patterns
    return "Onset date not recorded.", None


def _conservative(rng, spec):
    """returns (sentence, gold set, failed_sentence, gold_failed)"""
    if spec in ("cardiac", "maternity"):
        return "", set(), "", False
    options = [
        (f"Completed {rng.choice([4, 6, 8])} weeks of physiotherapy.", {"physical therapy"}),
        (f"Physiotherapy for {rng.choice(['six', '6', 'eight'])} weeks under supervision.", {"physical therapy"}),
        ("On NSAIDs (diclofenac 50 mg BD) for one month.", {"NSAID medication"}),
        ("Home exercise program taught and followed.", {"home exercise program"}),
        ("PT x8 sessions completed.", {"physical therapy"}),                  # not covered
        ("Tried ibuprofen for three weeks.", {"NSAID medication"}),           # not covered
        ("Has not attended physiotherapy yet.", set()),                       # negated
    ]
    k = rng.choice([1, 2])
    picks = rng.sample(options, k)
    if k == 2 and any(not p[1] for p in picks):   # never combine the "not attended" note with a treatment
        picks = [p for p in picks if p[1]] or picks[:1]
    sentence = " ".join(p[0] for p in picks)
    gold = set().union(*[p[1] for p in picks])
    if not gold:
        return sentence, gold, "", False
    fail = rng.choice([
        ("No significant improvement despite treatment.", True),
        ("Conservative management failed.", True),
        ("Symptoms persist despite therapy.", True),          # not covered
        ("Therapy has not failed; patient improving.", False),
        ("", False),
    ])
    return sentence, gold, fail[0], fail[1]


def _recommendation(rng, spec):
    proc = SPECIALITY[spec]["procedure"]
    return rng.choice([
        (f"Treating doctor recommends {proc}.", True),
        (f"Surgeon recommends {proc} given the findings.", True),
        (f"Plan: {proc} advised.", True),                       # not covered
        ("Plan: review after two weeks.", False),
    ])


def _imaging(rng, spec):
    text, label = SPECIALITY[spec]["imaging"]
    extra = {
        "cardiac": [("ECG showed ST elevation in V1-V4.", {"ECG"}), ("Troponin I elevated at 4.2 ng/mL.", {"laboratory tests"})],
        "ortho": [("Blood sugar and creatinine within normal limits.", {"laboratory tests"})],
        "maternity": [("CBC normal.", {"laboratory tests"})],
        "spine": [("No CT was done.", set())],
    }[spec]
    style = rng.choice(["main", "main+extra", "radiograph", "none"])
    if style == "main":
        return text + ".", {label}
    if style == "main+extra":
        e = rng.choice(extra)
        return f"{text}. {e[0]}", {label} | e[1]
    if style == "radiograph" and spec == "ortho":
        return "Weight-bearing radiograph shows bone-on-bone medial compartment.", {"X-ray"}   # 'radiograph' not covered
    return "", set()


def _admin(rng, spec):
    """pre-auth / emergency / room / PED sentences"""
    parts, gold = [], {"pre_authorisation": None, "emergency_admission": False, "room_category": None,
                       "room_rent_per_day": None, "ped_disclosed": False}
    ref = f"PA-2026-{rng.randint(10000, 99999)}"
    pa = rng.choice(["ref", "id", "tpa", "emergency", "none"])
    if pa == "ref":
        parts.append(f"Cashless pre-authorisation approved, reference no. {ref}.")
        gold["pre_authorisation"] = ref
    elif pa == "id":
        parts.append(f"Pre-auth ID: {ref} received from TPA.")                  # abbreviated, not covered
        gold["pre_authorisation"] = ref
    elif pa == "tpa":
        parts.append("TPA approval awaited at the time of admission.")
    elif pa == "emergency":
        parts.append("Patient admitted through the emergency department.")
        gold["emergency_admission"] = True
    room = rng.choice(["general ward", "semi-private room", "single private room", "none"])
    if room != "none":
        rent = {"general ward": 1500, "semi-private room": 3500, "single private room": 6500}[room]
        if rng.random() < 0.6:
            parts.append(f"Admitted to {room}. Room rent Rs. {rent:,} per day.")
            gold["room_rent_per_day"] = rent
        else:
            parts.append(f"Admitted to {room}.")
        gold["room_category"] = room
    if spec in ("ortho", "cardiac") and rng.random() < 0.4:
        cond = "osteoarthritis" if spec == "ortho" else "hypertension"
        parts.append(f"Known {cond}, disclosed in the proposal form at enrolment.")
        gold["ped_disclosed"] = True
    return " ".join(parts), gold


def _note(rng, spec, idx):
    sym_vocab = SPECIALITY[spec]["symptoms"]
    symptoms = set()
    lines = [f"--- PAGE 1 ---\nClinical note — synthetic patient {spec.upper()}-{idx:03d}"]
    if sym_vocab:
        symptoms = set(rng.sample(sym_vocab, 2))
        lines.append("Presenting complaints: " + ", ".join(sorted(symptoms)) + ".")
    elif spec == "cardiac":
        lines.append("Presenting complaint: central chest pain radiating to the left arm for 2 hours.")
    elif spec == "maternity":
        lines.append("G2P1 at 38 weeks gestation, previous LSCS.")
    elif spec == "ortho":
        lines.append("Bilateral knee pain with difficulty climbing stairs.")
    d_sentence, d_gold = _duration(rng, spec)
    if sym_vocab and "Low back pain" in d_sentence:
        symptoms = symptoms | {"low back pain"}       # the duration sentence names it too
    c_sentence, c_gold, f_sentence, f_gold = _conservative(rng, spec)
    i_sentence, i_gold = _imaging(rng, spec)
    r_sentence, r_gold = _recommendation(rng, spec)
    a_sentence, a_gold = _admin(rng, spec)
    lines += [s for s in (d_sentence, c_sentence, f_sentence, i_sentence) if s]
    lines.append("--- PAGE 2 ---")
    lines += [s for s in (a_sentence, r_sentence) if s]
    gold = {
        "duration_weeks": d_gold, "conservative_treatment": c_gold, "treatment_failed": f_gold,
        "physician_recommendation": r_gold, "symptoms": symptoms if sym_vocab else None,
        "investigations": i_gold, **a_gold,
    }
    return "\n".join(lines) + "\n", gold


def _generate_clinical(n_per_spec=8, seed=2026):
    rng = random.Random(seed)
    cases = []
    for spec in ("spine", "ortho", "cardiac", "maternity"):
        for i in range(1, n_per_spec + 1):
            text, gold = _note(rng, spec, i)
            cases.append({"id": f"{spec}-{i:02d}", "speciality": spec, "text": text, "gold": gold})
    return cases


GENERATED_CLINICAL = _generate_clinical()

# ---------------------------------------------------------------------------
# Hand-written notes for the end-to-end matching cases (also scored for extraction)
# ---------------------------------------------------------------------------

def _g(**kw):
    base = {"duration_weeks": None, "conservative_treatment": set(), "treatment_failed": False,
            "physician_recommendation": False, "symptoms": None, "investigations": set(),
            "pre_authorisation": None, "emergency_admission": False, "room_category": None,
            "room_rent_per_day": None, "ped_disclosed": False}
    base.update(kw)
    return base


MATCH_NOTES = {
    "cardiac-strong": ("""--- PAGE 1 ---
Patient admitted through the emergency department with central chest pain for 3 hours.
ECG showed ST elevation in leads V1-V4. Troponin I elevated.
Coronary angiography showed 95% stenosis of the proximal LAD.
--- PAGE 2 ---
Insurer intimated by the hospital within 6 hours of admission (call reference KH-INT-5531).
Admitted to general ward. Room rent Rs. 2,000 per day.
Treating cardiologist recommends PTCA with drug-eluting stent to the LAD for acute anterior STEMI.
""", _g(investigations={"ECG", "angiography", "laboratory tests"}, emergency_admission=True,
        room_category="general ward", room_rent_per_day=2000, physician_recommendation=True)),
    "cardiac-room": ("""--- PAGE 1 ---
Planned admission for angioplasty after positive stress test.
Coronary angiography report: 80% stenosis of the right coronary artery.
Cashless pre-authorisation approved, reference no. PA-2026-44120.
--- PAGE 2 ---
Admitted to single private room. Room rent Rs. 7,500 per day.
Cardiologist recommends elective PTCA to the RCA.
""", _g(investigations={"angiography"}, pre_authorisation="PA-2026-44120", room_category="single private room",
        room_rent_per_day=7500, physician_recommendation=True)),
    "cardiac-weak": ("""--- PAGE 1 ---
Chest discomfort on exertion. ECG normal at rest.
--- PAGE 2 ---
Plan: angioplasty advised by visiting consultant.
""", _g(investigations={"ECG"}, physician_recommendation=True)),
    "knee-strong": ("""--- PAGE 1 ---
Right knee pain for 20 weeks, progressive.
Completed 8 weeks of physiotherapy. On NSAIDs (aceclofenac) for two months.
No significant improvement in pain or walking distance.
X-ray right knee (weight-bearing): grade IV osteoarthritis with complete medial joint-space loss.
--- PAGE 2 ---
Osteoarthritis disclosed in the proposal form at enrolment in 2022.
Cashless pre-authorisation approved, reference no. PA-2026-30871.
Orthopaedic surgeon recommends right total knee replacement.
""", _g(duration_weeks=20, conservative_treatment={"physical therapy", "NSAID medication"}, treatment_failed=True,
        physician_recommendation=True, investigations={"X-ray"}, pre_authorisation="PA-2026-30871", ped_disclosed=True)),
    "knee-early": ("""--- PAGE 1 ---
Left knee pain for 8 weeks.
Physiotherapy for 3 weeks so far.
X-ray left knee: grade II osteoarthritis.
--- PAGE 2 ---
Surgeon recommends total knee replacement.
""", _g(duration_weeks=8, conservative_treatment={"physical therapy"}, physician_recommendation=True, investigations={"X-ray"})),
    "knee-ped": ("""--- PAGE 1 ---
Knee pain x 30 weeks. Completed 6 weeks of physiotherapy; conservative management failed.
X-ray knee shows severe osteoarthritis.
Osteoarthritis first diagnosed in January 2021, before the policy began in 2024.
--- PAGE 2 ---
Surgeon recommends total knee replacement.
""", _g(duration_weeks=30, conservative_treatment={"physical therapy"}, treatment_failed=True,
        physician_recommendation=True, investigations={"X-ray"})),
    "maternity-strong": ("""--- PAGE 1 ---
G1P0 at 38 weeks gestation.
USG at 37 weeks showed breech presentation with adequate liquor.
CBC and blood group documented.
--- PAGE 2 ---
Cashless pre-authorisation approved, reference no. PA-2026-61207.
Admitted to semi-private room. Room rent Rs. 3,500 per day.
Obstetrician recommends elective caesarean section in view of persistent breech presentation.
""", _g(investigations={"ultrasound", "laboratory tests"}, pre_authorisation="PA-2026-61207",
        room_category="semi-private room", room_rent_per_day=3500, physician_recommendation=True)),
    "maternity-emergency": ("""--- PAGE 1 ---
Brought to the emergency at 2 a.m. in labour with fetal distress.
USG showed reduced liquor.
--- PAGE 2 ---
Obstetrician recommends emergency caesarean section for fetal distress.
""", _g(investigations={"ultrasound"}, emergency_admission=True, physician_recommendation=True)),
    "maternity-room": ("""--- PAGE 1 ---
Elective LSCS for previous caesarean scar.
--- PAGE 2 ---
Admitted to deluxe room. Room rent Rs. 9,000 per day.
Plan: repeat LSCS.
""", _g(room_category="deluxe room", room_rent_per_day=9000, physician_recommendation=True)),
    "spine-strong": ("demo:rajesh_kumar_clinical_notes.txt", None),
    "spine-weak": ("demo:sunita_sharma_clinical_notes.txt", None),
    "spine-preauth": ("demo:arjun_mehta_clinical_notes.txt", None),
}


def note_text(key):
    text = MATCH_NOTES[key][0]
    return demo_file("clinical", text[5:]) if text.startswith("demo:") else text


# Requirement-level gold: (policy, note, [(substring of the requirement sentence, expected status)]).
# Status judged as a reviewer would from the note's facts.
MATCH_CASES = [
    ("cardiac-strong vs Kaveri PTCA", "kaveri-cardiac", "cardiac-strong", [
        ("Cashless pre-authorisation must be obtained before a planned", "PARTIAL"),   # emergency case: intimation instead
        ("intimate the insurer within 24 hours", "MATCH"),
        ("coronary angiography report showing significant stenosis", "MATCH"),
        ("document the clinical rationale for intervention", "MATCH"),
        ("Room rent is payable up to Rs. 5,000", "MATCH"),
    ]),
    ("cardiac-room vs Kaveri PTCA", "kaveri-cardiac", "cardiac-room", [
        ("Cashless pre-authorisation must be obtained before a planned", "MATCH"),
        ("coronary angiography report showing significant stenosis", "MATCH"),
        ("document the clinical rationale for intervention", "MATCH"),
        ("Room rent is payable up to Rs. 5,000", "CONFLICT"),
    ]),
    ("cardiac-weak vs Kaveri PTCA", "kaveri-cardiac", "cardiac-weak", [
        ("Cashless pre-authorisation must be obtained before a planned", "NOT_FOUND"),
        ("coronary angiography report showing significant stenosis", "PARTIAL"),      # only an ECG
        ("document the clinical rationale for intervention", "PARTIAL"),             # advised, no rationale
    ]),
    ("knee-strong vs Bharat TKR", "bharat-knee", "knee-strong", [
        ("Knee pain must have persisted for at least twelve", "MATCH"),
        ("six (6) weeks of physiotherapy together with a trial of NSAIDs", "MATCH"),
        ("conservative treatment failed to produce meaningful improvement", "MATCH"),
        ("X-ray of the knee showing advanced joint-space narrowing", "MATCH"),
        ("document the clinical rationale for joint replacement", "MATCH"),
        ("disclosed in the proposal form", "MATCH"),
    ]),
    ("knee-early vs Bharat TKR", "bharat-knee", "knee-early", [
        ("Knee pain must have persisted for at least twelve", "PARTIAL"),
        ("six (6) weeks of physiotherapy together with a trial of NSAIDs", "PARTIAL"),
        ("conservative treatment failed to produce meaningful improvement", "PARTIAL"),
        ("X-ray of the knee showing advanced joint-space narrowing", "PARTIAL"),        # grade II is not advanced
        ("document the clinical rationale for joint replacement", "MATCH"),
    ]),
    ("knee-ped vs Bharat TKR", "bharat-knee", "knee-ped", [
        ("Knee pain must have persisted for at least twelve", "MATCH"),
        ("six (6) weeks of physiotherapy together with a trial of NSAIDs", "PARTIAL"),  # no drug trial
        ("conservative treatment failed to produce meaningful improvement", "MATCH"),
        ("X-ray of the knee showing advanced joint-space narrowing", "MATCH"),
        ("disclosed in the proposal form", "CONFLICT"),                                 # diagnosed before inception, not disclosed
    ]),
    ("maternity-strong vs Navjeevan LSCS", "navjeevan-maternity", "maternity-strong", [
        ("obstetric ultrasound report documenting the indication", "MATCH"),
        ("document the clinical rationale for caesarean", "MATCH"),
        ("Cashless pre-authorisation must be obtained for a planned caesarean", "MATCH"),
        ("Room rent is payable up to Rs. 4,000", "MATCH"),
    ]),
    ("maternity-emergency vs Navjeevan LSCS", "navjeevan-maternity", "maternity-emergency", [
        ("obstetric ultrasound report documenting the indication", "MATCH"),
        ("document the clinical rationale for caesarean", "MATCH"),
        ("Cashless pre-authorisation must be obtained for a planned caesarean", "PARTIAL"),
    ]),
    ("maternity-room vs Navjeevan LSCS", "navjeevan-maternity", "maternity-room", [
        ("obstetric ultrasound report documenting the indication", "NOT_FOUND"),
        ("document the clinical rationale for caesarean", "PARTIAL"),
        ("Room rent is payable up to Rs. 4,000", "CONFLICT"),
    ]),
    ("spine-strong vs Bharat lumbar", "bharat-lumbar", "spine-strong", None),
    ("spine-weak vs Navjeevan cervical", "navjeevan-cervical", "spine-weak", None),
    ("spine-preauth vs Sahyog lumbar", "sahyog-lumbar", "spine-preauth", None),
]
# The three spine cases reuse the label-level gold of evaluation/dataset.py (MATCH_CASES).

# ---------------------------------------------------------------------------
# Rejection letters
# ---------------------------------------------------------------------------

CLAIM_FIELDS = ["claimId", "patientId", "payer", "procedure", "procedureCode", "denialCode", "amount", "dateOfService"]


def _letter(fmt, f):
    if fmt == "labelled":
        return (f"Insurer: {f['payer']}\nClaim No: {f['claimId']}\nPatient ID: {f['patientId']}\nProcedure: {f['procedure']}\n"
                f"Package Code: {f['procedureCode']}\nRejection Code: {f['denialCode']}\nClaimed Amount: Rs. {f['amount_str']}\n"
                f"Date of Admission: {f['dos_str']}\n")
    if fmt == "table":
        return (f"CLAIM REJECTION INTIMATION\n{f['payer']}\n\nClaim Number : {f['claimId']}\nMember / Patient ID : {f['patientId']}\n"
                f"Treatment / Procedure : {f['procedure']}\nPackage : {f['procedureCode']}\nReason Code : {f['denialCode']}\n"
                f"Amount Claimed : ₹{f['amount_str']}\nDate of Admission : {f['dos_str']}\n")
    return (f"Dear Sir/Madam, with reference to claim {f['claimId']} of member {f['patientId']} for {f['procedure']} "
            f"admitted on {f['dos_str']}, {f['payer']} regrets that the claim of ₹{f['amount_str']} has been rejected "
            f"under code {f['denialCode']}.")


_LETTER_FACTS = [
    ("kaveri", "CLM-2026-101", "PT-20101", "Kaveri Health Insurance Co. Ltd.", "PTCA with single stent", "PKG CRD-0310", "MED-NEC", 285000, "2026-08-12", "12/08/2026", "2,85,000"),
    ("kaveri", "CLM-2026-102", "PT-20102", "Kaveri Health Insurance Co. Ltd.", "Coronary Angioplasty", "PKG CRD-0311", "ROOM-RENT-CAP", 64000, "2026-09-03", "2026-09-03", "64,000"),
    ("bharat", "CLM-2026-103", "PT-20103", "Bharat Suraksha Health Insurance Ltd.", "Total Knee Replacement (Right)", "PKG ORT-0120", "PED-NONDISCLOSURE", 325000, "2026-07-21", "21-07-2026", "3,25,000"),
    ("bharat", "CLM-2026-104", "PT-20104", "Bharat Suraksha Health Insurance Ltd.", "Knee Arthroscopy", "PKG ORT-0102", "DOCS-INCOMPLETE", 98000, "2026-10-02", "2/10/2026", "98,000.00"),
    ("navjeevan", "CLM-2026-105", "PT-20105", "Navjeevan Health Insurance Co. Ltd.", "Elective LSCS", "PKG MAT-0042", "CASHLESS-DENIED", 85000, "2026-09-18", "18/9/2026", "85,000"),
    ("navjeevan", "CLM-2026-106", "PT-20106", "Navjeevan Health Insurance Co. Ltd.", "Emergency Caesarean Section", "PKG MAT-0043", "LATE-INTIMATION", 92000, "2026-10-11", "2026-10-11", "92,000"),
    ("sahyog", "CLM-2026-107", "PT-20107", "Sahyog General Insurance Ltd.", "Lumbar Microdiscectomy (L4-L5)", "PKG SPN-0412", "MED-NEC", 210000, "2026-08-27", "27/08/2026", "2,10,000"),
    ("sahyog", "CLM-2026-108", "PT-20108", "Sahyog General Insurance Ltd.", "Cervical Spine Admission", "PKG SPN-0219", "MIN-24H", 54000, "2026-09-30", "30-09-2026", "54,000"),
]
_FORMATS = ["labelled", "table", "labelled", "prose", "table", "labelled", "prose", "table"]

CLAIM_CASES = []
for (_, cid, pid, payer, proc, code, dcode, amt, dos, dos_str, amt_str), fmt in zip(_LETTER_FACTS, _FORMATS):
    facts = {"claimId": cid, "patientId": pid, "payer": payer, "procedure": proc, "procedureCode": code,
             "denialCode": dcode, "amount": float(amt), "dateOfService": dos, "dos_str": dos_str, "amount_str": amt_str}
    gold = {k: facts[k] for k in CLAIM_FIELDS}
    if fmt == "prose":
        gold["procedureCode"] = None   # not stated in a prose letter
    CLAIM_CASES.append({"id": f"{cid}-{fmt}", "format": fmt, "text": _letter(fmt, facts), "gold": gold})
