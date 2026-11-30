# ClaimAssist AI — End-to-End Test Pack

This folder tests **every part of the workflow** with ready-made documents: uploading a
rejection letter, the insurer's policy and the doctor's notes, analysis, fixing gaps,
generating the appeal, **review and approval by a second person**, recording the
insurer's decision, the Hindi letter, the Insurance Ombudsman complaint, batch analysis in
the background, OCR of a scanned letter, and keeping two hospitals' data apart.

All names, hospitals, insurers and policy numbers are **fictional**. Do not upload real
patient data.

The expected results below were produced by running these exact files through the real
analysis pipeline, so if you see something different, something is wrong.

---

## Before you start

1. Start the three services (each in its own terminal):

   | Service | Command | Check |
   |---|---|---|
   | AI service | `cd ai-service && source venv/bin/activate && uvicorn app.main:app --port 8000` | http://localhost:8000/health shows `"status":"ok"` and `"ocr":true` |
   | Server | `cd server && npm run dev` | prints `[db] Connected to MongoDB` |
   | Website | `cd client && npm run dev` | http://localhost:5173 opens |

2. Create the two test accounts once: `cd server && npm run seed`.
3. If you have run this pack before, reset it first: `cd server && npm run reset:test-pack`.
4. Tip: use one normal browser window for the **admin** and one private/incognito
   window for the **reviewer**, so you can switch without logging out.

### Accounts

| Role | Email | Password | Can do |
|---|---|---|---|
| **Admin** (Alex Rivera) | `admin@claimassist.demo` | `Demo1234!` | Upload letters, policies and notes; Analyze; Generate appeals; Batch work; Users; Audit Logs |
| **Reviewer** (Jordan Lee) | `reviewer@claimassist.demo` | `Demo1234!` | Read everything; edit, **approve** or **reject** appeals; record the insurer's decision; Hindi and Ombudsman documents |

**Who approves?** The person who generated an appeal can never approve it (separation of
duties). The admin generates; the **reviewer approves or rejects**. If the admin opens
their own draft, the Approve button is disabled with the message *"Second approval required"*.

### How each upload is done

| What | Where | What to fill in |
|---|---|---|
| Rejection letter | **Claims → Browse Files** | nothing; fields are read from the letter |
| Policy | **Policies** form | Insurer, Policy Name, Version, file (the Insurer must be typed exactly as shown) |
| Clinical notes | **Clinical Documents** form | Related Claim ID, Patient ID, Document Title, file (the Claim ID must be exact) |

---

## Case A — Strong cardiac case: generate → reviewer approves → Won
Folder `A_Cardiac_Strong_Case`. Patient Rahul Menon, angioplasty (PTCA) after a heart attack.

**As ADMIN**

1. **Claims → Browse Files →** `A1_Rejection_Letter_CLM-2026-301.pdf`.
   The claim opens. Check:

   | Field | Expected |
   |---|---|
   | Claim ID | CLM-2026-301 |
   | Patient / ID | Rahul Menon (Synthetic) / PT-30101 |
   | Insurer | Hridaya Health Insurance Co. Ltd. |
   | Procedure | Coronary Angioplasty (PTCA) with Drug-Eluting Stent |
   | Package / ICD-10 | PKG CAR-0501 / I21.0 |
   | Rejection code | MED-NEC |
   | Amount | ₹3,40,000 |
   | Admission / rejection date | 04/10/2026 / 16/10/2026 |

2. **Policies →** Insurer `Hridaya Health Insurance Co. Ltd.`, Policy Name
   `Hridaya Health - Coronary Angioplasty Guideline`, Version `2026.1`, file
   `A3_Policy_Hridaya_Coronary_Angioplasty.pdf` → **Upload Policy**. Expect **Indexed (8 chunks)**.
3. **Clinical Documents →** Related Claim ID `CLM-2026-301`, Patient ID `PT-30101`,
   Title `Discharge Summary - Rahul Menon`, file `A2_Clinical_Notes_Rahul_Menon.pdf`.
4. Open **CLM-2026-301 → Analyze Claim**. Expect **97.0 — Strong**, all **5 of 5 MATCH**:

   | Policy section | Status | Evidence the app should quote |
   |---|---|---|
   | 2.1 Planned admission | MATCH | Emergency admission, so planned pre-authorisation does not apply; insurer intimated within 6 hours |
   | 2.2 Emergency admission | MATCH | Insurer intimated within 6 hours (policy limit 24 hours) |
   | 3.1 Investigations | MATCH | ECG with ST elevation; coronary angiography showing 95% LAD stenosis |
   | 3.2 Treating doctor's documentation | MATCH | Cardiologist recommends PTCA with drug-eluting stent |
   | 4.1 Room rent limit | MATCH | ₹2,000 per day (general ward) against a ₹5,000 limit |

5. **Generate Appeal.** The review screen opens with the yellow note *"Second approval
   required"* and **Approve is disabled** for you. Optionally edit a sentence and
   **Save Changes**; the clock icon then shows version history.

**As REVIEWER**

6. **Appeals →** open CLM-2026-301 → read the letter (it starts *"AI-GENERATED DRAFT —
   REQUIRES HUMAN REVIEW"* and cites policy sections) → **Approve**.
   Expect the green banner *"This appeal has been approved"*. The admin gets a notification.
7. **Download PDF** → the full appeal packet opens.
8. **Mark as Submitted** → then **Won (₹3,40,000)**.
9. **Analytics** now counts one won appeal, ₹3,40,000 recovered.

---

## Case B — Gaps found → reviewer rejects → extra document → Strong → approved
Folder `B_Knee_Gaps_Then_Fixed`. Patient Anita Deshpande, total knee replacement.

**As ADMIN**

1. **Claims → Browse Files →** `B1_Rejection_Letter_CLM-2026-302.pdf`
   (CLM-2026-302, Sthira General Insurance Ltd., ₹2,60,000, MED-NEC).
2. **Policies →** Insurer `Sthira General Insurance Ltd.`, Policy Name
   `Sthira General - Total Knee Replacement Guideline`, Version `2026.1`,
   file `B4_Policy_Sthira_Total_Knee_Replacement.pdf`. Expect **Indexed (8 chunks)**.
3. **Clinical Documents →** Related Claim ID `CLM-2026-302`, Patient ID `PT-30202`,
   Title `OPD Notes - Anita Deshpande`, file **`B2_OPD_Notes_Anita_Deshpande.pdf` only**.
4. **Analyze Claim.** Expect **67.5 — Moderate**: 3 MATCH and 3 NOT_FOUND.
   - MATCH: 2.1 duration (20 weeks), 2.2 conservative treatment (physiotherapy + NSAIDs), 2.3 treatment failed
   - NOT_FOUND: 2.4 weight-bearing X-ray, 2.5 surgeon's documentation, 3 pre-existing disease disclosed
   - The **AI Analysis** tab's *Fix the gaps* checklist lists the documents that would close them.
5. **Generate Appeal.** The letter says *"Documentation not found in the provided records"*
   for the three gaps.

**As REVIEWER**

6. Open the appeal → **Reject** (the evidence is incomplete).

**As ADMIN**

7. **Clinical Documents →** upload a **second** document for the same claim:
   Related Claim ID `CLM-2026-302`, Patient ID `PT-30202`, Title
   `Surgeon Letter and X-ray`, file `B3_Surgeon_Letter_and_Xray_Report.pdf`.
8. Open CLM-2026-302 → **Analyze Claim** again. Both documents are now read together.
   Expect **97.0 — Strong**, **6 of 6 MATCH** (X-ray grade IV osteoarthritis; surgeon recommends
   right TKR; osteoarthritis disclosed in the proposal form).
9. **Generate Appeal** again (the old draft stays in version history).

**As REVIEWER**

10. Open the new draft → **Approve** → **Mark as Submitted**.

---

## Case C — Scanned letter (OCR) → room-rent conflict → partly paid → Hindi letter and Ombudsman
Folder `C_Maternity_Room_Rent_Escalation`. Patient Fatima Sheikh, planned caesarean;
she stayed in a ₹9,000/day room when the policy allows ₹4,000.

**As ADMIN**

1. **Claims → Browse Files →** the **scanned image** `C1b_Rejection_Letter_SCANNED.png`.
   Because it was read by OCR, nothing is saved yet: a **"Check the extracted details"** form opens.
   Expect these warnings and fix the fields:

   | Field | OCR reads | Correct it to |
   |---|---|---|
   | Claimed amount (flagged) | 2120000 (the ₹ sign is read as "2") | **120000** |
   | ICD-10 code (flagged) | 032.1 (letter O read as zero) | **O32.1** |
   | Hospital | may show a stray dot, e.g. "Anandi Mother and Child. Hospital" | Anandi Mother and Child Hospital, Lucknow |

   Then **Create claim**. (No OCR on your machine? Upload `C1_Rejection_Letter_CLM-2026-303.pdf`
   instead; it is read without any warnings.)
2. **Policies →** Insurer `Matrika Health Insurance Ltd.`, Policy Name
   `Matrika Health - Caesarean Delivery Guideline`, Version `2026.1`,
   file `C3_Policy_Matrika_Caesarean_Delivery.pdf`. Expect **Indexed (7 chunks)**.
3. **Clinical Documents →** Related Claim ID `CLM-2026-303`, Patient ID `PT-30303`,
   Title `Antenatal and Discharge Notes`, file `C2_Clinical_Notes_Fatima_Sheikh.pdf`.
4. **Analyze Claim.** Expect **79.9 — Moderate**:
   - MATCH: 2.1 ultrasound (breech), 2.2 obstetrician's rationale, 3.1 pre-authorisation PA-2026-61207
   - **CONFLICT: 3.2 room rent ₹9,000 per day against a ₹4,000 limit**
   - The AI Analysis tab explains the cap: without the conflict the score would be 86.9, but a
     record that contradicts the policy cannot be a Strong case for the full amount.
5. **Generate Appeal.**

**As REVIEWER**

6. **Approve** → **Mark as Submitted** → **Partially won** → amount `60000` → **Save**.
7. Under **Follow-on documents**:
   - **Hindi copy**: a Hindi letter with the same citations and amounts.
   - **Ombudsman complaint**: expect **eligible**, trigger *"partly allowed"*, and a filing
     deadline one year from today. (The button stays disabled until the appeal is marked submitted.)

---

## Case D — Batch import and background analysis
Folder `D_Batch_Background_Analysis`. Do this **after cases A–C** (it uses their policies).

**As ADMIN**

1. **Claims → Batch Import (CSV) →** `D1_Batch_Claims.csv`.
   Expect **5 imported** (CLM-2026-311 to 315) and **1 skipped** (the row with no claim ID).
2. **Clinical Documents →** upload notes for two of them:
   - `D2_Notes_CLM-2026-311_Deepak_Nair.pdf`: Related Claim ID `CLM-2026-311`, Patient ID `PT-31101`
   - `D3_Notes_CLM-2026-312_Sunil_Patwardhan.pdf`: Related Claim ID `CLM-2026-312`, Patient ID `PT-31102`
3. **Claims → Analyze unscored.** A progress panel appears and fills as the claims are analysed
   two at a time in the background (you can leave the page). Expect:

   | Claim | Result |
   |---|---|
   | CLM-2026-311 | **97.6 Strong** (pre-auth PA-2026-44120, ₹4,500 room within the ₹5,000 limit) |
   | CLM-2026-312 | **59.6 Weak** (only 8 weeks of pain and 3 weeks of physiotherapy; the policy needs 12 and 6) |
   | CLM-2026-313, 314, 315 | **failed**: *"No clinical notes found for claim …"*. This is expected and shows the error handling. |

   Any other unscored claims already in your database are analysed too.
4. When the batch ends, the bell shows *"Batch analysis finished: … analysed, … failed"*.

---

## Case E — A second hospital cannot see the first hospital's data

1. Log out. **Create an account**: any name, e.g. email `owner@sunrise.test`, password
   `Sunrise1234!`, Hospital → **Register a new hospital** → `Sunrise Test Hospital`.
   You become **Admin of Sunrise Test Hospital** (shown under your name, top right).
2. **Claims** is **empty**: none of the cases above are visible.
3. Upload `A1_Rejection_Letter_CLM-2026-301.pdf` again. It **succeeds** (the same claim ID
   can exist in two hospitals). **Analyze Claim** fails with *"No indexed policy found for insurer
   Hridaya…"*, because the policy you uploaded in case A belongs to the other hospital.
4. **Settings → Hospital** shows Sunrise's own **invite code**. In a private window, create
   another account with **Join my hospital with an invite code** and that code. It joins
   Sunrise as a **Reviewer** and sees only Sunrise's claim.
5. Log back in as `admin@claimassist.demo`: everything from cases A–D is still there, and the
   Sunrise claim is not.

---

## If something goes wrong

| Message | Cause and fix |
|---|---|
| "Claim CLM-2026-30x already exists" | The pack was run before. Run `npm run reset:test-pack` in `server`. |
| "No indexed policy found for insurer …" | The Insurer on the policy form was typed differently. Upload the policy again with the exact name above. |
| "No clinical notes found for claim …" | The Related Claim ID on the notes was wrong (or, in case D, these claims have no notes on purpose). |
| Scanned image gives an OCR error | Tesseract is not installed; use the PDF letter. |
| Approve is greyed out | You generated this appeal. Approve as the reviewer. |
| Ombudsman complaint is greyed out | Mark the approved appeal as submitted first. |

Small differences in OCR text on another computer are possible; the review form is there to
catch them.

## Reset
`cd server && npm run reset:test-pack` removes the claims CLM-2026-301 to 303 and 311 to 315,
the Hridaya, Sthira and Matrika policies, their notes, analyses, appeals, jobs, notifications and
audit entries in every hospital. Accounts and the Sunrise hospital from case E are kept.
