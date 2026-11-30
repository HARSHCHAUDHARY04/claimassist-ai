# ClaimAssist AI

[![CI](https://github.com/HARSHCHAUDHARY04/Mini-Project-/actions/workflows/ci.yml/badge.svg)](https://github.com/HARSHCHAUDHARY04/Mini-Project-/actions/workflows/ci.yml)
![Node](https://img.shields.io/badge/node-20%2B-339933?logo=node.js&logoColor=white)
![Python](https://img.shields.io/badge/python-3.10--3.12-3776AB?logo=python&logoColor=white)
![React](https://img.shields.io/badge/react-18-61DAFB?logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)

**Live demo:** https://mini-project-tawny-one.vercel.app

**AI-assisted claim denial analysis, policy retrieval, clinical evidence matching, and appeal drafting — in one workflow.**

> ⚠️ **Educational prototype.** Uses synthetic/demo patient and insurance data only. Does not connect
> to real EHRs or insurance systems. Does not provide legal or medical advice. Every generated
> appeal is labeled **AI-GENERATED DRAFT — REQUIRES HUMAN REVIEW**. Do not upload real patient
> information.

---

## 1. Project Overview

ClaimAssist AI demonstrates how AI can help healthcare billing teams turn a denied insurance claim
into an evidence-backed appeal. The core workflow:

```
CLAIM → DENIAL ANALYSIS → POLICY RAG → CLINICAL EVIDENCE → REQUIREMENT MATCHING → APPEAL GENERATION → PDF PACKET
```

A billing admin uploads (or loads the bundled demo) a denied claim/EOB, an insurance policy, and
patient clinical notes. The AI service extracts structured data from all three, retrieves the
relevant policy sections via a real RAG pipeline, matches policy requirements against clinical
evidence, computes an explainable appealability score, and drafts a fully cited appeal letter that
a reviewer approves/rejects and can download as a PDF packet.

## 2. Features

- **Claim parsing** — PDF/TXT/CSV/JSON or scanned-image upload with regex-based structured field
  extraction. When the claim ID is missing, or OCR read a field it commonly gets wrong (the ₹ sign,
  the letter O in ICD-10 codes), a review form shows the extracted fields with warnings and nothing
  is saved until a person confirms them.
- **Grounded LLM extraction fallback** — when regex misses fields, a live LLM may fill them, but
  every value must be found in the source text (`grounding.py`) or it is rejected and reported.
  For clinical notes the LLM only *locates* verbatim quotes; values are still derived from those
  quotes by deterministic rules. Each claim field records whether it came from `regex`, `llm`, or
  `heuristic`.
- **OCR** — scanned PDF pages (no usable text layer) and PNG/JPG/TIFF uploads are OCR'd with
  Tesseract. `GET /health` on the AI service reports whether OCR is available.
- **Rejection code analysis** — a dictionary of 20 Indian health-insurance rejection reasons
  (MED-NEC, DIAG-ONLY, DOCS-INCOMPLETE, PED-NONDISCLOSURE, PED-WAITING, INITIAL-WAITING,
  SPECIFIC-WAITING, PERM-EXCLUSION, MIN-24H, LATE-INTIMATION, CASHLESS-DENIED, ROOM-RENT-CAP,
  NON-PAYABLE, SI-EXHAUSTED, POLICY-LAPSED, NON-NETWORK, OPD-NOT-COVERED, COPAY, DUPLICATE,
  FRAUD-SUSPECT) with, for each: typical resolution (appeal vs. corrected claim), recommended next
  step, documents to gather, and an appeal strategy that leads the generated letter. Unknown codes
  are handled gracefully.
- **Policy library + hybrid RAG** — PDF/TXT policies are chunked (respecting section/page structure),
  embedded with `all-MiniLM-L6-v2` (run through fastembed / ONNX), and indexed in FAISS by default (or Qdrant Cloud, if
  configured). Retrieval blends embedding similarity with BM25 keyword scores
  (`0.6 × cosine + 0.4 × BM25`); if the embedding model can't be loaded (no internet, no local
  copy) it falls back to BM25 alone, so search keeps working offline. `GET /health` reports which
  mode is active. Results are citation-ready (`section`, `page`, `relevance`).
- **Clinical evidence extraction** — structured, source-tracked evidence (duration, conservative
  treatment, treatment failure, physician recommendation) pulled deterministically from clinical
  notes so nothing is hallucinated. Every clinical document attached to a claim is read together
  (oldest first, with continuous page numbers), so a report uploaded later to fix a gap counts when
  the claim is analysed again. Beyond spine surgery it also reads investigations (MRI, CT,
  ECG, echo, angiography, ultrasound…), pre-authorisation references, emergency admission and how
  soon the insurer was intimated, room
  category and per-day room rent, and pre-existing-disease disclosure, so knee replacement,
  cardiac (PTCA) and maternity (LSCS) policies are matched too — including room-rent caps
  (`CONFLICT` when the rent is above the policy limit).
- **Requirement matching** — every policy requirement is matched against evidence as
  `MATCH` / `PARTIAL` / `NOT_FOUND` / `CONFLICT` with a confidence score. Missing evidence is never
  auto-marked as satisfied.
- **Explainable appealability score (0–100)** — a weighted, auditable breakdown (policy
  satisfaction, clinical evidence strength, documentation completeness, denial specificity) with a
  disclaimer that it is **not** an approval probability.
- **Evidence-grounded appeal generation** — the letter is assembled from verified evidence with
  inline citations; unmatched requirements explicitly say *"Documentation not found in the provided
  records."* Swappable LLM backend (deterministic mock by default; Google Gemini or Anthropic
  Claude optional).
- **Fix-the-gaps checklist** — every `NOT_FOUND`/`PARTIAL` requirement gets a list of documents
  that would satisfy it and the appealability score it would reach if resolved (computed with the
  real scoring function), ranked by score gain.
- **Ask AI (claim chat)** — Q&A over the claim's indexed policy and analysis. Every answer cites its
  sources; citations the model invents are stripped. Offline (mock) mode answers extractively.
- **Multi-policy comparison** — score the claim's clinical evidence against up to four payers'
  policies side by side.
- **Appeal Review screen** — split-screen review with Regenerate / Edit / Approve / Reject /
  Download PDF, plus **version history** with a word-level diff against the current letter and
  one-click restore (restores are themselves undoable).
- **Appeal deadline tracking** — the filing deadline is computed from the denial date (or,
  conservatively, the date of service) and a per-claim insurer window (default 365 days). Deadlines
  show on the claim, the Claims list, and the Dashboard; a background job notifies users once when
  a claim is within 14 days and again if it goes overdue.
- **Outcome tracking** — after approval, mark an appeal submitted, then record Won / Partially won
  (with amount) / Denial upheld. Analytics shows win rate, recovered dollars, win rate by denial
  code, and win rate by appealability class (does the score predict outcomes?).
- **Several hospitals on one install** — every claim, policy, appeal, analysis, notification,
  audit entry and job belongs to a hospital. A Mongoose plugin filters every query and stamps
  every new record with the signed-in user's hospital, so one hospital can never see another's
  data. Staff join with an invite code (Settings → Hospital); whoever registers a new hospital
  becomes its admin. Existing data is moved into a default hospital automatically on start-up.
- **Background batch analysis** — "Analyze unscored" on the Claims page (or "Analyze all" after a
  batch import) queues the analyses in MongoDB and works through them two at a time, with a live
  progress panel, automatic retries for temporary AI-service errors, cancel, and a notification
  when the batch is finished. Several server instances can share the queue safely.
- **Insurance Ombudsman complaint** — when the insurer rejects the grievance or doesn't answer
  within 30 days, the app drafts a complaint under Rule 14 of the Insurance Ombudsman Rules, 2017,
  and checks eligibility (written grievance first, filed within one year, claim ≤ ₹50 lakh).
- **Appeal letters in Hindi** — a Hindi version of the approved letter for the patient, with the
  policy citations, amounts and dates kept exactly as in the English letter.
- **Deadline e-mails** — the same 14-day / overdue deadline alerts are also e-mailed to the
  hospital's admins and the claim's uploader (`DEADLINE_EMAILS=false` turns e-mails off).
- **Time-saved study** — Analytics has a tool for timing people preparing the same appeal by hand
  and with ClaimAssist; it reports median minutes, % time saved and speed-up.
- **Score vs. outcome chart** — a scatter plot of appealability score against % recovered for
  decided appeals, with the correlation, so you can check whether the score predicts outcomes.
- **Batch import & triage** — upload a CSV/JSON of many denied claims; they're ranked by estimated
  recoverable dollars (denial-code overturn prior × amount, replaced by the appealability score once
  analyzed). A sample file is at `data/demo/claims/batch_claims.csv`.
- **Appeal Packet PDF** — a professional, multi-section PDF (claim summary → denial analysis →
  policy requirements → clinical evidence → generated appeal → evidence & citations).
- **Dashboard & Analytics** — claims/denials/appeals/recovery stats with Recharts visualizations.
- **Demo Mode** — a "Load Demo Case" button that loads three synthetic cases (each with its own
  payer policy and clinical notes) so you can demo everything without uploading files:
  `CLM-2026-001` strong MED-NEC lumbar microdiscectomy, `CLM-2026-002` weak MED-NEC cervical
  admission (gaps), and `CLM-2026-003` CASHLESS-DENIED lumbar microdiscectomy against a stricter
  policy.
- **Measured accuracy** — two hand-labelled evaluation sets and scripts (`ai-service/evaluation/`)
  reporting extraction precision/recall/F1, parsing accuracy, retrieval Hit@k/MRR (TF-IDF, BM25,
  MiniLM and hybrid) and matching accuracy across spine, orthopaedic, cardiac and maternity cases,
  plus a script that measures whether the LLM fallback helps. See [§11](#11-evaluation).

## 3. Architecture

```
React (Vite + Tailwind)
        |
        v
Node.js / Express API  ---- MongoDB
        |
        v
Python FastAPI AI Service
   ├── Claim Parser
   ├── Document Processor (PyMuPDF)
   ├── Policy Indexer + RAG Engine (MiniLM via fastembed + FAISS/Qdrant)
   ├── Clinical Evidence Extractor
   ├── Requirement Extractor + Matcher
   ├── Appealability Scorer
   ├── Appeal Generator (LLM provider abstraction: mock | gemini | anthropic)
   └── PDF Packet Generator (ReportLab)
```

The Node backend owns auth, users, claims, appeals, dashboard analytics, and file metadata, and
orchestrates calls to the Python AI service. The Python service owns all document processing, RAG,
extraction, matching, scoring, and generation logic, and never lets the LLM invent policy sections,
clinical facts, or citations — it only formats evidence that was already retrieved/extracted
upstream.

## 4. Tech Stack

| Layer | Stack |
|---|---|
| Frontend | React, Vite, Tailwind CSS, React Router, Recharts, Axios |
| Backend | Node.js, Express, MongoDB, Mongoose, JWT auth |
| AI Service | Python, FastAPI, fastembed (all-MiniLM-L6-v2, ONNX), FAISS/Qdrant, Tesseract OCR |
| Document processing | PyMuPDF, pandas |
| PDF generation | ReportLab |

## 5. Project Structure

```
claimassist-ai/
├── client/            React frontend
├── server/             Node/Express backend
├── ai-service/         Python FastAPI AI service
└── data/demo/           Synthetic demo fixtures (claim, policy, clinical notes)
```

## 6. Installation

### Prerequisites
- Node.js 20+ (20.19 or newer)
- Python 3.10–3.12 (3.13+ has no wheels for some pinned AI dependencies; Docker uses 3.10)
- MongoDB running locally (or a MongoDB Atlas URI)

### 6.1 Clone & install

```bash
# Backend
cd server
npm install
cp .env.example .env   # edit MONGO_URI / JWT_SECRET if needed

# AI service
cd ../ai-service
python3.10 -m venv venv         # any 3.10–3.12 works
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env

# Frontend
cd ../client
npm install
cp .env.example .env
```

> **Note:** fastembed downloads the `all-MiniLM-L6-v2` ONNX model (~90MB) from Hugging Face on
> first use. fastembed was chosen over sentence-transformers because it needs no PyTorch, which
> keeps the AI service inside free-tier memory limits.

### 6.2 Environment Variables

**`server/.env`**
```
PORT=5001
MONGO_URI=mongodb://127.0.0.1:27017/claimassist
JWT_SECRET=replace-this-with-a-long-random-string
AI_SERVICE_URL=http://127.0.0.1:8000
AI_SERVICE_TOKEN=          # optional shared secret; must match the AI service's value
CLIENT_ORIGIN=http://localhost:5173
RESEND_API_KEY=            # optional: email password-reset links and deadline alerts
MAIL_FROM=ClaimAssist AI <onboarding@resend.dev>
DEADLINE_EMAILS=true       # "false" keeps deadline alerts in-app only

# Hospitals (multi-tenant)
DEFAULT_ORGANIZATION_NAME=Default Hospital   # hospital for existing data and plain sign-ups
ALLOW_ORGANIZATION_SIGNUP=true               # "false": new hospitals can't self-register

# Background analysis queue
JOB_WORKER=true            # "false" on instances that should not process jobs
JOB_CONCURRENCY=2          # analyses run at the same time per instance
JOB_POLL_MS=2000
JOB_STALE_MS=600000        # a job "running" longer than this is re-queued
```

**`ai-service/.env`**
```
LLM_PROVIDER=gemini      # or "anthropic" or "mock"
LLM_API_KEY=              # your Gemini API key (get one at https://aistudio.google.com/apikey)
LLM_MODEL=gemini-2.5-flash

EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2
EMBEDDING_MODEL_PATH=     # optional: folder with a local all-MiniLM-L6-v2 ONNX copy (no download)
RETRIEVAL_MODE=hybrid     # hybrid (default) | dense | keyword
HYBRID_DENSE_WEIGHT=0.6   # weight of embedding similarity in hybrid mode

VECTOR_STORE=faiss        # or "qdrant" for a hosted Qdrant Cloud cluster
VECTOR_INDEX_DIR=./storage/indexes

# Only used when VECTOR_STORE=qdrant (get these from cloud.qdrant.io):
QDRANT_URL=
QDRANT_API_KEY=
QDRANT_COLLECTION=claimassist_policy_chunks
QDRANT_VECTOR_SIZE=384

PACKET_OUTPUT_DIR=./storage/packets
AI_SERVICE_TOKEN=          # optional; when set, every /ai request must send it
```

The appeal letter is always assembled first from verified, evidence-grounded text (see
`ai-service/app/generation/appeal_generator.py`) — the LLM is only ever asked to polish grammar
and phrasing of that already-correct draft under a system instruction that forbids adding any new
fact, policy section, or citation. This holds regardless of which provider you use.

**Never commit real API keys.** Put them only in your local `.env` files (already gitignored).

**`client/.env`**
```
VITE_API_BASE_URL=http://localhost:5001/api/v1
```

Never hardcode API keys or commit `.env` files.

### 6.3 Run everything with Docker

```bash
cp .env.example .env        # set JWT_SECRET (compose refuses to start without it)
docker compose up --build
docker compose exec server node scripts/seed.js   # demo accounts, run once
```

Web app on http://localhost:5173, API on http://localhost:5001, AI service docs on
http://localhost:8000/docs. All images run as non-root users and expose health checks; the client is
a static production build served by nginx.

## 7. Running Locally

Open three terminals:

```bash
# Terminal 1 — AI service
cd ai-service
source venv/bin/activate
uvicorn app.main:app --reload --port 8000

# Terminal 2 — Backend
cd server
npm run seed     # creates demo admin/reviewer accounts (run once)
npm run dev

# Terminal 3 — Frontend
cd client
npm run dev
```

Visit **http://localhost:5173**.

### Demo login
```
admin@claimassist.demo / Demo1234!      (Admin / Billing Staff)
reviewer@claimassist.demo / Demo1234!   (Reviewer)
```

Self-registered accounts (email or Google) start as **Reviewer**; an admin promotes users from
**Users**. The admin who generates an appeal cannot approve it — log in as the reviewer to approve.

## 8. Demo Workflow

> **Full end-to-end test:** `Demo_Test_Pack/00_START_HERE.md` (also as PDF) walks through five
> cases with ready-made letters, policies and notes: a strong cardiac case approved by a second
> person, a knee case whose gaps are fixed with a second document, a scanned maternity letter with
> a room-rent conflict escalated to the Ombudsman, batch background analysis, and a second
> hospital that cannot see the first one's data. Every expected score in it was produced by the
> real pipeline. Reset with `npm run reset:test-pack` in `server`.

1. Log in.
2. On the Dashboard, click **Load Demo Case** (loads all three demo claims).
3. You'll land on claim `CLM-2026-001` (MED-NEC — not medically necessary, lumbar microdiscectomy). Try
   `CLM-2026-002` afterwards to see a Weak score and the Fix-the-Gaps checklist.
4. Click **Analyze Claim** — the bundled synthetic insurer policy is already indexed; the analysis retrieves
   the relevant sections via RAG, extracts clinical evidence, matches requirements, and computes
   the appealability score.
5. Explore the **Denial Analysis**, **Policy Evidence**, **Clinical Evidence**, and **AI Analysis**
   tabs.
6. Click **Generate Appeal** to draft a cited appeal letter.
7. On the **Appeal Review** screen: review, edit if needed, **Approve** or **Reject**, then
   **Download PDF** for the full appeal packet. Open **Version history** (clock icon) to diff or
   restore earlier drafts.
8. Once approved, use **Payer Outcome** to mark the appeal submitted and later record the result;
   the Analytics page picks it up.
9. Try **Ask AI** and **Compare Policies** on the claim, and the **Fix the Gaps** checklist on the
   AI Analysis tab.
10. On **Claims**, click **Batch Import (CSV)** and choose `data/demo/claims/batch_claims.csv` to see
    batch triage (two rows are intentionally invalid to show skip reporting).
11. On the approved appeal, open **Follow-on documents** for the Hindi letter and, if the insurer
    rejects the grievance or doesn't reply in 30 days, the Insurance Ombudsman complaint.
12. On **Claims**, click **Analyze unscored** to analyse every remaining claim in the background and
    watch the progress panel. In **Settings → Hospital**, copy the invite code a colleague uses to
    join your hospital.

## 9. API Documentation

### Node/Express (`/api`)
| Method | Route | Description |
|---|---|---|
| POST | `/auth/register` | Create an account |
| POST | `/auth/login` | Log in, returns JWT |
| GET | `/auth/me` | Current user |
| POST | `/claims/demo` | Load the synthetic demo case |
| POST | `/claims/upload` | Upload + parse a claim/EOB file (PDF/TXT/CSV/JSON/image) |
| POST | `/claims/batch-upload` | Import many claims from CSV/JSON, ranked by priority |
| POST | `/claims` | Create a claim |
| GET | `/claims` | List claims (`sort=recent\|priority\|amount`) |
| GET | `/claims/:id` | Get a claim |
| PUT | `/claims/:id` | Update a claim |
| DELETE | `/claims/:id` | Delete a claim |
| POST | `/claims/:id/analyze` | Run the full AI pipeline (waits for the result) |
| POST | `/claims/analyze-batch` | Queue background analyses (`claimIds` or `scope: "unanalyzed"`) |
| GET | `/jobs` | Recent background jobs |
| GET | `/jobs/batches/:batchId` | Progress of a batch |
| DELETE | `/jobs/batches/:batchId` | Cancel a batch's queued jobs |
| POST | `/jobs/:id/retry` | Re-queue a failed job |
| GET | `/claims/:id/analysis` | Get stored analysis |
| POST | `/claims/:id/generate-appeal` | Generate the appeal letter |
| POST | `/claims/:id/chat` | Ask a cited question about the claim |
| POST | `/claims/:id/compare-policies` | Score the claim against several policies |
| POST | `/policies/upload` | Upload a policy document |
| POST | `/policies/index-text` | Index a policy from raw text (used by demo mode) |
| POST | `/policies/:id/index` | Index an uploaded policy file |
| GET | `/policies` | List policies |
| POST | `/clinical-documents/upload` | Upload a clinical document |
| GET | `/clinical-documents` | List clinical documents |
| POST | `/rag/search` | Direct RAG policy search |
| GET | `/appeals` | List appeals |
| GET | `/appeals/:id` | Get an appeal |
| PUT | `/appeals/:id` | Edit appeal content |
| POST | `/appeals/:id/approve` | Approve/reject an appeal |
| GET | `/appeals/:id/pdf` | Download the appeal packet PDF |
| POST | `/appeals/:id/versions/:index/restore` | Restore an earlier letter version |
| POST | `/appeals/:id/outcome` | Record payer outcome (PENDING/WON/PARTIAL/LOST) |
| POST | `/appeals/:id/translate` | Hindi version of the letter (`language: "hi"`) |
| POST | `/appeals/:id/ombudsman` | Insurance Ombudsman complaint + eligibility check |
| GET/POST/DELETE | `/time-study` | Time-saved study entries and summary |
| GET/PUT | `/organization` | Current hospital (admins can rename) |
| POST | `/organization/invite-code` | Rotate the hospital's invite code |
| GET | `/dashboard/stats` | Dashboard/analytics stats |

### Python AI Service (`/ai`)
`POST /parse-claim` · `POST /extract-clinical-evidence` · `POST /index-policy` ·
`POST /retrieve-policy` · `POST /extract-requirements` · `POST /match-evidence` ·
`POST /score-appealability` · `POST /generate-appeal` · `POST /generate-packet` ·
`POST /translate-appeal` · `POST /ombudsman-complaint` ·
`GET /denial-codes/{code}` · `POST /parse-claims-batch` · `POST /gap-advice` · `POST /claim-chat`

Interactive docs available at `http://localhost:8000/docs` while the AI service is running.

## 10. Database Schema (MongoDB)

`Organization`, `User`, `Patient`, `Claim`, `Policy`, `ClinicalDocument`, `Analysis`, `Evidence`,
`Appeal`, `Notification`, `AuditLog`, `Job`, `TimeStudy` — see `server/src/models/`. Every model
except `Organization` carries an `organization` field (added by
`models/plugins/tenantScope.js`); claim and patient IDs are unique per hospital.
`npm run migrate:organizations` runs the upgrade by hand (the server also runs it on start-up).

## 11. Evaluation

```bash
cd ai-service
python -m evaluation.evaluate             # original spine set  -> evaluation/RESULTS.md
python -m evaluation.evaluate_extended    # 4 specialities      -> evaluation/RESULTS_EXTENDED.md
python -m evaluation.evaluate --no-embeddings   # offline: skip the MiniLM retriever
LLM_PROVIDER=gemini LLM_API_KEY=... python -m evaluation.evaluate_llm   # LLM fallback -> RESULTS_LLM.md
python -m evaluation.evaluate_llm --selftest    # no key: checks invented LLM answers are rejected
```

The **extended set** (`evaluation/dataset_extended.py`) covers spine, orthopaedic (knee
replacement), cardiac (PTCA) and maternity (LSCS) cases: 51 clinical notes, 12 rejection letters
in labelled, table and prose layouts, 46 retrieval queries over 6 policies, and 12 end-to-end cases
with 51 labelled policy requirements. With the LLM fallback off:

| Component | Metric | Result |
|---|---|---|
| Clinical evidence extraction | micro precision / recall / F1 | 100% / 92% / 0.96 |
| Rejection-letter parsing | field accuracy | 88% (84/96) |
| Policy retrieval, TF-IDF / BM25 | MRR | 0.76 / 0.80 |
| Policy retrieval, MiniLM / **hybrid** | MRR (Hit@1) | 0.83 (74%) / **0.84 (76%)** |
| Requirement matching | status accuracy | 88% (51 requirements) |

On the original spine set, requirement matching is 100% (13/13); demo cases score 97.3 (Strong),
40.0 (Weak) and 66.7 (Moderate).

Building the extended set found real bugs, now fixed: "Rs." ended a policy sentence early, so
room-rent limits were never extracted; room rent written as "room at Rs. 9,000 per day" was missed;
and with a live LLM the letter parser skipped its pattern heuristics, so an unhelpful LLM made prose
letters worse than no LLM. Running the test pack (below) through the real pipeline then found
more: only the first clinical document of a claim was read; a claim without a patient ID could
pick up another patient's notes; the policy search only asked spine questions, so room-rent and
disclosure sections were missed; "6 weeks of physiotherapy" was treated as a symptom-duration
rule; emergency intimation was never recognised; documentation completeness only counted spine
fields, which capped non-spine cases near 84; and OCR reads ₹ as a digit. All are fixed, and an
amount read by OCR without a ₹ sign now opens a review form instead of being saved. `evaluate_llm.py --selftest` now checks that every invented LLM answer
is rejected and that nothing gets worse (126 of 126 rejected). The real Gemini comparison needs
your own API key and has not been run in this repository. Remaining misses are listed at the end
of each results file. `tests/` includes regression floors so CI fails if these numbers drop.

## 12. Security Model

- Per-IP rate limiting: 500 req / 15 min on the API, 20 / 15 min on login, register and password
  endpoints. `trust proxy` is set so limits apply per client behind Render's proxy.
- Request bodies on auth routes are type- and length-validated; `$`-prefixed keys are stripped from
  all input to block NoSQL operator injection.
- Helmet security headers, CORS locked to the frontend origin, 2 MB JSON limit, 15 MB uploads with
  extension **and** MIME checks.
- Database credentials are redacted from logs; `/health` reports database connectivity.

- JWT (12 h) + bcrypt; 5 failed logins lock the account for 15 minutes.
- Roles are re-read from MongoDB on every request, so a role change or deleted account takes effect
  immediately.
- Self-registration and Google sign-up create **reviewers**; only admins can promote. The only
  exception is the person who registers a brand-new hospital, who becomes that hospital's admin
  (`ALLOW_ORGANIZATION_SIGNUP=false` disables this).
- Hospital isolation is enforced in the data layer, not in each controller: every query, update,
  delete and aggregation is filtered to the signed-in user's hospital, and new records are stamped
  with it. Policy IDs passed to the AI service are checked against the hospital's own policies, and
  file paths are never accepted from the client.
- Separation of duties: the user who generated an appeal cannot approve it.
- The AI service requires a shared secret (`AI_SERVICE_TOKEN`, sent as `x-internal-token`) on every
  `/ai` route when set; the Render blueprint generates it and shares it with the backend.
- Password resets are emailed through Resend when `RESEND_API_KEY` and `MAIL_FROM` are set, and
  printed to the server console otherwise.

## 12.1 Engineering Quality

| Area | What's in place |
| --- | --- |
| Tests | Vitest (server 83 + React 38) and pytest (AI service 93): 210+ tests |
| Lint | ESLint on server and client, enforced in CI |
| CI | GitHub Actions: lint → test → build for all three services, then Docker image builds |
| Builds | Locked dependencies (`npm ci`), route-level code splitting, vendor chunks |
| Containers | Multi-stage client build, production-only Node deps, non-root users, health checks |

Run the checks locally:

```bash
cd server && npm run lint && npm test
cd client && npm run lint && npm test && npm run build
cd ai-service && LLM_PROVIDER=mock python -m pytest tests/
```

## 13. Project Limitations

- Uses only synthetic/demo data; not connected to any real EHR, clearinghouse, or payer system.
- Claim/clinical extraction is regex/rule-based first. The grounded LLM fallback only runs with a
  live LLM provider; in mock mode, unlabeled documents get simple pattern heuristics.
- The default LLM provider is a deterministic mock (no external API calls); set
  `LLM_PROVIDER=gemini` with a `LLM_API_KEY` to have Google Gemini polish the already
  evidence-grounded draft, or `LLM_PROVIDER=anthropic` to use a Claude model instead.
- OCR needs the Tesseract binary (installed in the AI service Docker image; install it locally with
  `brew install tesseract` / `apt install tesseract-ocr`). Accuracy depends on scan quality.
- Denial-code overturn priors and deadline windows are illustrative defaults, not payer data.
- Vector indexes are stored on local disk (FAISS) by default; a managed Qdrant Cloud backend is
  available via `VECTOR_STORE=qdrant` for a hosted alternative.
- Authorization is a simple two-role (Admin/Reviewer) scheme per hospital, not enterprise
  RBAC/SSO.
- All tests run without a real MongoDB (driver calls are stubbed); run a staging deployment
  against a real database before relying on it.
- The time-saved study and score-vs-outcome chart only become meaningful once real people and
  real insurer decisions are recorded; the app ships with no such data.

## 14. Future Improvements

- Fine-grained audit trail and e-signature on appeal approval.
- Real payer API integrations (would require moving well beyond prototype scope).
- Configurable requirement-matching rules per policy type.

## 15. Related Projects

- **[AI Policy Navigator](https://ai-policy-navigator.vercel.app/)** — a companion project that helps
  individuals find, search, and compare insurance policies with AI-powered recommendations. Use it
  to discover a suitable policy; use ClaimAssist AI to analyze denials and appeal against one.
  It's linked from the ClaimAssist sidebar, the Policy Library page, and the landing page footer.

---

*Generated by ClaimAssist AI — Educational Prototype.*
