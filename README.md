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
  extraction and a manual-correction path when extraction confidence is low.
- **Grounded LLM extraction fallback** — when regex misses fields, a live LLM may fill them, but
  every value must be found in the source text (`grounding.py`) or it is rejected and reported.
  For clinical notes the LLM only *locates* verbatim quotes; values are still derived from those
  quotes by deterministic rules. Each claim field records whether it came from `regex`, `llm`, or
  `heuristic`.
- **OCR** — scanned PDF pages (no usable text layer) and PNG/JPG/TIFF uploads are OCR'd with
  Tesseract. `GET /health` on the AI service reports whether OCR is available.
- **Denial code analysis** — a demo CARC/RARC-style dictionary of 22 codes (CO-4, CO-11, CO-16,
  CO-18, CO-22, CO-27, CO-29, CO-45, CO-50, CO-96, CO-97, CO-109, CO-119, CO-151, CO-167, CO-197,
  CO-236, CO-252, PR-1, PR-2, PR-3, PR-204, OA-23) with, for each: typical resolution (appeal vs.
  corrected claim), recommended next step, documents to gather, and an appeal strategy that leads
  the generated letter. Unknown codes are handled gracefully.
- **Policy library + real RAG** — PDF/TXT policies are chunked (respecting section/page structure),
  embedded with `all-MiniLM-L6-v2` (run through fastembed / ONNX), and indexed in FAISS by default (or Qdrant Cloud, if
  configured). Retrieval returns citation-ready
  results (`section`, `page`, `relevance`).
- **Clinical evidence extraction** — structured, source-tracked evidence (duration, conservative
  treatment, treatment failure, physician recommendation) pulled deterministically from clinical
  notes so nothing is hallucinated.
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
  conservatively, the date of service) and a per-claim payer window (default 180 days). Deadlines
  show on the claim, the Claims list, and the Dashboard; a background job notifies users once when
  a claim is within 14 days and again if it goes overdue.
- **Outcome tracking** — after approval, mark an appeal submitted, then record Won / Partially won
  (with amount) / Denial upheld. Analytics shows win rate, recovered dollars, win rate by denial
  code, and win rate by appealability class (does the score predict outcomes?).
- **Batch import & triage** — upload a CSV/JSON of many denied claims; they're ranked by estimated
  recoverable dollars (denial-code overturn prior × amount, replaced by the appealability score once
  analyzed). A sample file is at `data/demo/claims/batch_claims.csv`.
- **Appeal Packet PDF** — a professional, multi-section PDF (claim summary → denial analysis →
  policy requirements → clinical evidence → generated appeal → evidence & citations).
- **Dashboard & Analytics** — claims/denials/appeals/recovery stats with Recharts visualizations.
- **Demo Mode** — a "Load Demo Case" button that loads three synthetic cases (each with its own
  payer policy and clinical notes) so you can demo everything without uploading files:
  `CLM-2026-001` strong CO-50 lumbar MRI, `CLM-2026-002` weak CO-50 cervical MRI (gaps), and
  `CLM-2026-003` CO-197 prior-authorization denial against a stricter 8-week policy.
- **Measured accuracy** — a hand-labelled evaluation set and script (`ai-service/evaluation/`)
  reporting extraction precision/recall/F1, parsing accuracy, retrieval Hit@k/MRR (MiniLM vs. a
  TF-IDF baseline) and matching accuracy. See [§11](#11-evaluation).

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
RESEND_API_KEY=            # optional: email password-reset links (else printed to console)
MAIL_FROM=ClaimAssist AI <onboarding@resend.dev>
```

**`ai-service/.env`**
```
LLM_PROVIDER=gemini      # or "anthropic" or "mock"
LLM_API_KEY=              # your Gemini API key (get one at https://aistudio.google.com/apikey)
LLM_MODEL=gemini-2.5-flash

EMBEDDING_MODEL=sentence-transformers/all-MiniLM-L6-v2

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

1. Log in.
2. On the Dashboard, click **Load Demo Case** (loads all three demo claims).
3. You'll land on claim `CLM-2026-001` (CO-50 — Medical Necessity, MRI Lumbar Spine). Try
   `CLM-2026-002` afterwards to see a Weak score and the Fix-the-Gaps checklist.
4. Click **Analyze Claim** — this indexes the bundled synthetic ABC Health MRI policy, retrieves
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
| POST | `/claims/:id/analyze` | Run the full AI pipeline |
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
| GET | `/dashboard/stats` | Dashboard/analytics stats |

### Python AI Service (`/ai`)
`POST /parse-claim` · `POST /extract-clinical-evidence` · `POST /index-policy` ·
`POST /retrieve-policy` · `POST /extract-requirements` · `POST /match-evidence` ·
`POST /score-appealability` · `POST /generate-appeal` · `POST /generate-packet` ·
`GET /denial-codes/{code}` · `POST /parse-claims-batch` · `POST /gap-advice` · `POST /claim-chat`

Interactive docs available at `http://localhost:8000/docs` while the AI service is running.

## 10. Database Schema (MongoDB)

`User`, `Patient`, `Claim`, `Policy`, `ClinicalDocument`, `Analysis`, `Evidence`,
`Appeal`, `Notification`, `AuditLog` — see `server/src/models/`.

## 11. Evaluation

```bash
cd ai-service
python -m evaluation.evaluate            # writes evaluation/RESULTS.md
python -m evaluation.evaluate --no-embeddings   # offline: skip the MiniLM retriever
```

The labelled set (`evaluation/dataset.py`) has 10 clinical notes, 4 EOBs, 14 retrieval queries over
3 policies and 3 end-to-end cases, including deliberately hard ones (informal phrasing, negation,
unlabeled prose). With the LLM fallback off, the deterministic pipeline scores:

| Component | Metric | Result |
|---|---|---|
| Clinical evidence extraction | micro precision / recall / F1 | 100% / 92% / 0.96 |
| Claim (EOB) parsing | field accuracy | 88% (28/32) |
| Policy retrieval, TF-IDF baseline | Hit@1 / MRR / Recall@6 | 79% / 0.84 / 87% |
| Requirement matching | status accuracy | 92% (12/13) |

The evaluation found two extractor bugs, now fixed: negated findings ("no weakness reported",
"therapy has not failed") counted as positive, and "home exercise plan" was not recognised. F1
rose from 0.93 to 0.96 and precision from 96% to 100%. The remaining misses are the hard cases that
regex cannot handle by design; those are what the grounded LLM fallback is for. Run the script
where the MiniLM model can download to add the embedding-retriever row. `tests/` includes
regression floors so CI fails if these numbers drop.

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
- Self-registration and Google sign-up create **reviewers**; only admins can promote.
- Separation of duties: the user who generated an appeal cannot approve it.
- The AI service requires a shared secret (`AI_SERVICE_TOKEN`, sent as `x-internal-token`) on every
  `/ai` route when set; the Render blueprint generates it and shares it with the backend.
- Password resets are emailed through Resend when `RESEND_API_KEY` and `MAIL_FROM` are set, and
  printed to the server console otherwise.

## 12.1 Engineering Quality

| Area | What's in place |
| --- | --- |
| Tests | Vitest (server + React components) and pytest (AI service), 130+ tests |
| Lint | ESLint on server and client, enforced in CI |
| CI | GitHub Actions: lint → test → build for all three services, then Docker image builds |
| Builds | Locked dependencies (`npm ci`), route-level code splitting, vendor chunks |
| Containers | Multi-stage client build, production-only Node deps, non-root users, health checks |

Run the checks locally:

```bash
cd server && npm run lint && npm test
cd client && npm run lint && npm test && npm run build
cd ai-service && python -m pytest tests/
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
- Authorization is a simple two-role (Admin/Reviewer) scheme, not enterprise RBAC/SSO; all users
  see all claims (no per-organization data scoping).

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
