# ClaimAssist AI - Evaluation Results

Generated 2026-11-24 by `python -m evaluation.evaluate`. Dataset: `evaluation/dataset.py` (10 clinical notes, 4 rejection letters, 14 retrieval queries over 3 policies, 3 end-to-end cases). All data is synthetic and hand-labelled; LLM fallback disabled (mock provider), so these numbers measure the deterministic pipeline. Hard cases are included on purpose.

## 1. Clinical evidence extraction

| Field | TP | FP | FN | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- | --- |
| duration | 8 | 0 | 1 | 100% | 89% | 0.94 |
| conservative_treatment | 11 | 0 | 1 | 100% | 92% | 0.96 |
| treatment_failed | 5 | 0 | 1 | 100% | 83% | 0.91 |
| physician_recommendation | 6 | 0 | 1 | 100% | 86% | 0.92 |
| symptoms | 16 | 0 | 0 | 100% | 100% | 1.00 |
| **all fields (micro)** | 46 | 0 | 4 | 100% | 92% | **0.96** |

## 2. Claim rejection-letter parsing (regex, no LLM)

| Field | Correct | Accuracy |
| --- | --- | --- |
| claimId | 4/4 | 100% |
| patientId | 3/4 | 75% |
| payer | 3/4 | 75% |
| procedure | 3/4 | 75% |
| procedureCode | 4/4 | 100% |
| denialCode | 4/4 | 100% |
| amount | 4/4 | 100% |
| dateOfService | 3/4 | 75% |
| **all fields** | 28/32 | **88%** |

## 3. Policy retrieval (RAG)

| Retriever | Hit@1 | Hit@3 | MRR | Recall@6 |
| --- | --- | --- | --- | --- |
| TF-IDF keyword baseline | 79% | 86% | 0.83 | 87% |
| BM25 keyword (offline fallback) | 79% | 79% | 0.83 | 87% |
| MiniLM embeddings only | 79% | 86% | 0.85 | 96% |
| Hybrid MiniLM + BM25 (production) | 79% | 79% | 0.83 | 94% |

Sensitivity of the hybrid to the dense weight w (production default 0.6, chosen before this sweep):

| w | Hit@1 | Hit@3 | MRR | Recall@6 |
| --- | --- | --- | --- | --- |
| 0.3 | 79% | 79% | 0.83 | 94% |
| 0.4 | 79% | 79% | 0.84 | 94% |
| 0.5 | 79% | 79% | 0.83 | 94% |
| 0.6 | 79% | 79% | 0.83 | 94% |
| 0.7 | 79% | 79% | 0.83 | 94% |
| 0.8 | 79% | 79% | 0.83 | 94% |

## 4. Requirement matching and scores

Status accuracy vs. reviewer labels: **100%** (13 labelled requirements).

|  | pred MATCH | pred PARTIAL | pred NOT_FOUND |
| --- | --- | --- | --- |
| gold MATCH | 8 | 0 | 0 |
| gold PARTIAL | 0 | 4 | 0 |
| gold NOT_FOUND | 0 | 0 | 1 |

| Case | Requirements | MATCH | PARTIAL | NOT_FOUND | Score | Class |
| --- | --- | --- | --- | --- | --- | --- |
| demo-001 vs Bharat Suraksha lumbar guideline | 6 | 6 | 0 | 0 | 97.3 | Strong |
| demo-002 vs Navjeevan cervical guideline | 4 | 0 | 3 | 1 | 40.0 | Weak |
| demo-003 vs Sahyog lumbar guideline | 6 | 3 | 1 | 2 | 66.7 | Moderate |

## 5. Where it fails

| Case | Field | Expected | Got |
| --- | --- | --- | --- |
| hard-informal-phrasing | duration | 9 | null |
| hard-informal-phrasing | conservative_treatment | ["physical therapy"] | [] |
| hard-informal-phrasing | treatment_failed | true | false |
| hard-informal-phrasing | physician_recommendation | true | false |
| hard-prose-letter | patientId | "PT-10099" | null |
| hard-prose-letter | payer | "Sahyog General Insurance Ltd." | null |
| hard-prose-letter | procedure | "knee arthroscopy" | null |
| hard-prose-letter | dateOfService | "2026-05-14" | null |
