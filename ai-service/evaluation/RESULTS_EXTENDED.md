# ClaimAssist AI - Extended Evaluation (4 specialities)

Generated 2026-11-24 by `python -m evaluation.evaluate_extended`. 51 clinical notes, 12 rejection letters, 46 retrieval queries over 6 policies, 12 end-to-end matching cases (51 labelled requirements). All synthetic; gold labels come from the facts each note was written with, and several notes are deliberately phrased in ways the extractor was not written for. LLM fallback off (deterministic pipeline).

## 1. Clinical and administrative evidence extraction

| Field | TP | FP | FN | Precision | Recall | F1 |
| --- | --- | --- | --- | --- | --- | --- |
| duration | 19 | 0 | 6 | 100% | 76% | 0.86 |
| conservative_treatment | 25 | 0 | 9 | 100% | 74% | 0.85 |
| treatment_failed | 12 | 0 | 1 | 100% | 92% | 0.96 |
| physician_recommendation | 38 | 0 | 2 | 100% | 95% | 0.97 |
| symptoms | 39 | 0 | 0 | 100% | 100% | 1.00 |
| investigations | 24 | 0 | 1 | 100% | 96% | 0.98 |
| pre_authorisation | 17 | 0 | 0 | 100% | 100% | 1.00 |
| emergency_admission | 6 | 0 | 0 | 100% | 100% | 1.00 |
| room_category | 27 | 0 | 0 | 100% | 100% | 1.00 |
| room_rent_per_day | 21 | 0 | 0 | 100% | 100% | 1.00 |
| ped_disclosed | 5 | 0 | 0 | 100% | 100% | 1.00 |
| **all fields (micro)** | 233 | 0 | 19 | 100% | 92% | **0.96** |

By speciality (micro over all scored fields):

| Speciality | Notes | Precision | Recall | F1 |
| --- | --- | --- | --- | --- |
| spine | 18 | 100% | 89% | 0.94 |
| ortho | 11 | 100% | 90% | 0.95 |
| cardiac | 11 | 100% | 100% | 1.00 |
| maternity | 11 | 100% | 97% | 0.99 |

## 2. Rejection-letter parsing (regex, no LLM)

| Field | Correct | Accuracy |
| --- | --- | --- |
| claimId | 12/12 | 100% |
| patientId | 9/12 | 75% |
| payer | 9/12 | 75% |
| procedure | 9/12 | 75% |
| procedureCode | 12/12 | 100% |
| denialCode | 12/12 | 100% |
| amount | 12/12 | 100% |
| dateOfService | 9/12 | 75% |
| **all fields** | 84/96 | **88%** |

| Letter format | Letters | Field accuracy |
| --- | --- | --- |
| original | 4 | 88% |
| labelled | 3 | 100% |
| table | 3 | 100% |
| prose | 2 | 50% |

## 3. Policy retrieval

| Retriever | Hit@1 | Hit@3 | MRR | Recall@6 |
| --- | --- | --- | --- | --- |
| TF-IDF keyword baseline | 65% | 80% | 0.76 | 93% |
| BM25 keyword (offline fallback) | 70% | 85% | 0.80 | 93% |
| MiniLM embeddings only | 74% | 89% | 0.83 | 95% |
| Hybrid MiniLM + BM25 (production) | 76% | 87% | 0.84 | 95% |

Hybrid dense weight w (default 0.6, fixed before this sweep):

| w | Hit@1 | Hit@3 | MRR | Recall@6 |
| --- | --- | --- | --- | --- |
| 0.3 | 72% | 89% | 0.82 | 95% |
| 0.4 | 74% | 89% | 0.83 | 95% |
| 0.5 | 76% | 89% | 0.84 | 95% |
| 0.6 | 76% | 87% | 0.84 | 95% |
| 0.7 | 76% | 87% | 0.84 | 95% |
| 0.8 | 76% | 89% | 0.84 | 95% |

## 4. Requirement matching

Status accuracy: **88%** (51 labelled requirements; 0 gold requirements were not extracted from the policy at all).

|  | pred MATCH | pred PARTIAL | pred NOT_FOUND | pred CONFLICT | not extracted |
| --- | --- | --- | --- | --- | --- |
| gold MATCH | 31 | 0 | 0 | 0 | 0 |
| gold PARTIAL | 4 | 9 | 1 | 0 | 0 |
| gold NOT_FOUND | 0 | 0 | 3 | 0 | 0 |
| gold CONFLICT | 0 | 1 | 0 | 2 | 0 |

| Case | Requirements | MATCH | PARTIAL | NOT_FOUND | CONFLICT | Score | Class |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cardiac-strong vs Kaveri PTCA | 5 | 5 | 0 | 0 | 0 | 97.0 | Strong |
| cardiac-room vs Kaveri PTCA | 5 | 4 | 0 | 0 | 1 | 79.9 | Moderate |
| cardiac-weak vs Kaveri PTCA | 5 | 2 | 0 | 3 | 0 | 62.6 | Moderate |
| knee-strong vs Bharat TKR | 6 | 6 | 0 | 0 | 0 | 97.0 | Strong |
| knee-early vs Bharat TKR | 6 | 2 | 3 | 1 | 0 | 59.6 | Weak |
| knee-ped vs Bharat TKR | 6 | 4 | 2 | 0 | 0 | 79.8 | Moderate |
| maternity-strong vs Navjeevan LSCS | 4 | 4 | 0 | 0 | 0 | 97.0 | Strong |
| maternity-emergency vs Navjeevan LSCS | 4 | 2 | 1 | 1 | 0 | 68.4 | Moderate |
| maternity-room vs Navjeevan LSCS | 4 | 0 | 0 | 3 | 1 | 14.0 | Insufficient Evidence |
| spine-strong vs Bharat lumbar | 6 | 6 | 0 | 0 | 0 | 97.3 | Strong |
| spine-weak vs Navjeevan cervical | 4 | 0 | 3 | 1 | 0 | 40.0 | Weak |
| spine-preauth vs Sahyog lumbar | 6 | 3 | 1 | 2 | 0 | 66.7 | Moderate |

## 5. Where it fails

| Case | Field / requirement | Expected | Got |
| --- | --- | --- | --- |
| spine-01 | conservative_treatment | ['physical therapy'] | [] |
| spine-03 | conservative_treatment | ['physical therapy'] | [] |
| spine-04 | duration | 6 | None |
| spine-04 | conservative_treatment | ['physical therapy'] | [] |
| spine-05 | duration | 6 | None |
| spine-05 | conservative_treatment | ['physical therapy'] | [] |
| spine-06 | conservative_treatment | ['NSAID medication', 'home exercise program'] | ['home exercise program'] |
| spine-08 | duration | 16 | None |
| ortho-02 | duration | 4 | None |
| ortho-03 | conservative_treatment | ['NSAID medication', 'physical therapy'] | [] |
| ortho-04 | conservative_treatment | ['NSAID medication', 'physical therapy'] | ['physical therapy'] |
| ortho-04 | investigations | ['X-ray'] | [] |
| ortho-06 | duration | 3 | None |
| maternity-room | physician_recommendation | True | False |
| hard-informal-phrasing | duration | 9 | None |
| hard-informal-phrasing | conservative_treatment | ['physical therapy'] | [] |
| hard-informal-phrasing | treatment_failed | True | False |
| hard-informal-phrasing | physician_recommendation | True | False |
| hard-prose-letter | patientId | PT-10099 | None |
| hard-prose-letter | payer | Sahyog General Insurance Ltd. | None |
| hard-prose-letter | procedure | knee arthroscopy | None |
| hard-prose-letter | dateOfService | 2026-05-14 | None |
| CLM-2026-104-prose | patientId | PT-20104 | None |
| CLM-2026-104-prose | payer | Bharat Suraksha Health Insurance Ltd. | None |
| CLM-2026-104-prose | procedure | Knee Arthroscopy | None |
| CLM-2026-104-prose | dateOfService | 2026-10-02 | None |
| CLM-2026-107-prose | patientId | PT-20107 | None |
| CLM-2026-107-prose | payer | Sahyog General Insurance Ltd. | None |
| CLM-2026-107-prose | procedure | Lumbar Microdiscectomy (L4-L5) | None |
| CLM-2026-107-prose | dateOfService | 2026-08-27 | None |
| cardiac-strong vs Kaveri PTCA | Cashless pre-authorisation must be obtained before a planned PTCA admi | PARTIAL | MATCH |
| cardiac-weak vs Kaveri PTCA | A coronary angiography report showing significant stenosis must be on  | PARTIAL | MATCH |
| cardiac-weak vs Kaveri PTCA | The treating cardiologist must document the clinical rationale for int | PARTIAL | MATCH |
| knee-early vs Bharat TKR | Weight-bearing X-ray of the knee showing advanced joint-space narrowin | PARTIAL | MATCH |
| knee-ped vs Bharat TKR | Osteoarthritis present before the policy start date is covered only if | CONFLICT | PARTIAL |
| maternity-room vs Navjeevan LSCS | The treating obstetrician must document the clinical rationale for cae | PARTIAL | NOT_FOUND |
