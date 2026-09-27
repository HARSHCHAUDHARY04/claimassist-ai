# ClaimAssist AI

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
  embedded with Sentence-Transformers, and indexed in FAISS by default (or Qdrant Cloud, if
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
- **Demo Mode** — a "Load Demo Case" button that populates the full workflow with a synthetic MRI
  medical-necessity claim so you can demo everything without uploading files.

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
   ├── Policy Indexer + RAG Engine (Sentence-Transformers + FAISS/Qdrant)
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
| AI Service | Python, FastAPI, LangChain-style modular services, Sentence-Transformers, FAISS/Qdrant |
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
- Node.js 18+
- Python 3.10+
- MongoDB running locally (or a MongoDB Atlas URI)

### 6.1 Clone & install

```bash
# Backend
cd server
npm install
cp .env.example .env   # edit MONGO_URI / JWT_SECRET if needed

# AI service
cd ../ai-service
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env

# Frontend
cd ../client
npm install
cp .env.example .env
```

> **Note:** `sentence-transformers` will download the `all-MiniLM-L6-v2` model (~80MB) on first
> use. `faiss-cpu` and `sentence-transformers` are the heaviest installs — this is expected.

### 6.2 Environment Variables

**`server/.env`**
```
PORT=5000
MONGO_URI=mongodb://127.0.0.1:27017/claimassist
JWT_SECRET=replace-this-with-a-long-random-string
AI_SERVICE_URL=http://127.0.0.1:8000
CLIENT_ORIGIN=http://localhost:5173
```

**`ai-service/.env`**
```
LLM_PROVIDER=gemini      # or "anthropic" or "mock"
LLM_API_KEY=              # your Gemini API key (get one at https://aistudio.google.com/apikey)
LLM_MODEL=gemini-2.5-flash

EMBEDDING_MODEL=all-MiniLM-L6-v2

VECTOR_STORE=faiss        # or "qdrant" for a hosted Qdrant Cloud cluster
VECTOR_INDEX_DIR=./storage/indexes

# Only used when VECTOR_STORE=qdrant (get these from cloud.qdrant.io):
QDRANT_URL=
QDRANT_API_KEY=
QDRANT_COLLECTION=claimassist_policy_chunks
QDRANT_VECTOR_SIZE=384

PACKET_OUTPUT_DIR=./storage/packets
```

The appeal letter is always assembled first from verified, evidence-grounded text (see
`ai-service/app/generation/appeal_generator.py`) — the LLM is only ever asked to polish grammar
and phrasing of that already-correct draft under a system instruction that forbids adding any new
fact, policy section, or citation. This holds regardless of which provider you use.

**Never commit real API keys.** Put them only in your local `.env` files (already gitignored).

**`client/.env`**
```
VITE_API_BASE_URL=http://localhost:5000/api
```

Never hardcode API keys or commit `.env` files.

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

## 8. Demo Workflow

1. Log in.
2. On the Dashboard, click **Load Demo Case**.
3. You'll land on claim `CLM-2026-001` (CO-50 — Medical Necessity, MRI Lumbar Spine).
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

`User`, `Patient`, `Claim`, `Policy`, `PolicyChunk`, `ClinicalDocument`, `Analysis`, `Evidence`,
`Appeal` — see `server/src/models/`.

## 11. Project Limitations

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
- Authentication is a simple two-role (Admin/Reviewer) JWT scheme, not enterprise RBAC/SSO.

## 12. Future Improvements

- Fine-grained audit trail and e-signature on appeal approval.
- Real payer API integrations (would require moving well beyond prototype scope).
- Configurable requirement-matching rules per policy type.

## 13. Related Projects

- **[AI Policy Navigator](https://ai-policy-navigator.vercel.app/)** — a companion project that helps
  individuals find, search, and compare insurance policies with AI-powered recommendations. Use it
  to discover a suitable policy; use ClaimAssist AI to analyze denials and appeal against one.
  It's linked from the ClaimAssist sidebar, the Policy Library page, and the landing page footer.

---

*Generated by ClaimAssist AI — Educational Prototype.*
