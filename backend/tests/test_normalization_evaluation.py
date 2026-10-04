import json
from pathlib import Path

from ingestion.evaluation import evaluate_predictions

LABELS = Path(__file__).parent / "fixtures/v3_normalization_labels.json"


def test_release_evaluation_thresholds_are_machine_enforced():
    labels = json.loads(LABELS.read_text())["records"]
    predictions = [
        {
            "entity_id": label["entity_id"],
            "output": label["expected"],
            "locked_facts_preserved": True,
            "invented_urls": 0,
            "unsupported_dates": 0,
            "schema_valid": True,
        }
        for label in labels
    ]

    metrics = evaluate_predictions(labels, predictions)

    assert metrics.release_accepted
    assert metrics.primary_kind_accuracy == 1
    assert metrics.formats_f1 == 1
    assert metrics.audience_tags_f1 == 1


def test_release_evaluation_rejects_unsafe_or_inaccurate_outputs():
    labels = json.loads(LABELS.read_text())["records"]
    predictions = [
        {
            "entity_id": label["entity_id"],
            "output": {**label["expected"], "kind": "OTHER", "formats": []},
            "locked_facts_preserved": False,
            "invented_urls": 1,
            "unsupported_dates": 1,
            "schema_valid": False,
        }
        for label in labels
    ]

    metrics = evaluate_predictions(labels, predictions)

    assert not metrics.release_accepted
    assert metrics.invented_url_count == len(labels)
    assert metrics.schema_invalid_count == len(labels)
