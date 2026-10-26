from app.services.clinical_extractor import extract_clinical_evidence
from evaluation import evaluate


def test_negated_symptom_is_not_extracted():
    ev = extract_clinical_evidence("Neck pain for 3 weeks. No trauma, fever, or weakness reported.")
    assert "neck pain" in ev["symptoms"]
    assert "weakness" not in ev["symptoms"]


def test_negated_failure_is_not_treatment_failure():
    ev = extract_clinical_evidence("Four weeks of physical therapy so far; therapy has not failed and pain is improving.")
    assert ev["treatment_failed"] is False


def test_affirmed_failure_still_counts():
    ev = extract_clinical_evidence("Six weeks of physical therapy with no significant improvement.")
    assert ev["treatment_failed"] is True


def test_home_exercise_plan_counts_as_conservative_treatment():
    ev = extract_clinical_evidence("Patient followed a home exercise plan for six weeks.")
    assert "home exercise program" in ev["conservative_treatment"]


# Regression guards: the labelled evaluation set must not get worse.
def test_clinical_extraction_quality_floor():
    micro = evaluate.eval_clinical()["micro"]
    assert micro["precision"] >= 0.95
    assert micro["f1"] >= 0.95


def test_matching_accuracy_floor():
    assert evaluate.eval_matching()["accuracy"] >= 0.9


def test_keyword_retrieval_floor():
    assert evaluate.eval_retrieval(evaluate.TfidfRetriever)["mrr"] >= 0.8
