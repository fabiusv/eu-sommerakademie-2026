from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class NormalizationEvaluation:
    total: int
    locked_facts_preserved: float
    invented_url_count: int
    unsupported_date_count: int
    primary_kind_accuracy: float
    formats_f1: float
    audience_tags_f1: float
    schema_invalid_count: int

    @property
    def release_accepted(self) -> bool:
        return (
            self.locked_facts_preserved == 1
            and self.invented_url_count == 0
            and self.unsupported_date_count == 0
            and self.primary_kind_accuracy >= 0.90
            and self.formats_f1 >= 0.85
            and self.audience_tags_f1 >= 0.85
            and self.schema_invalid_count == 0
        )


def evaluate_predictions(labels: list[dict], predictions: list[dict]) -> NormalizationEvaluation:
    expected_by_id = {item["entity_id"]: item for item in labels}
    predicted_by_id = {item["entity_id"]: item for item in predictions}
    if expected_by_id.keys() != predicted_by_id.keys():
        missing = sorted(expected_by_id.keys() - predicted_by_id.keys())
        extra = sorted(predicted_by_id.keys() - expected_by_id.keys())
        raise ValueError(f"prediction identities differ; missing={missing}, extra={extra}")
    total = len(labels)
    if not total:
        raise ValueError("evaluation set cannot be empty")
    kind_matches = 0
    locked_matches = 0
    invented_urls = 0
    unsupported_dates = 0
    schema_invalid = 0
    format_counts = [0, 0, 0]
    audience_counts = [0, 0, 0]
    for entity_id, label in expected_by_id.items():
        prediction = predicted_by_id[entity_id]
        expected = label["expected"]
        output = prediction["output"]
        kind_matches += int(output["kind"] == expected["kind"])
        locked_matches += int(prediction.get("locked_facts_preserved") is True)
        invented_urls += int(prediction.get("invented_urls", 0))
        unsupported_dates += int(prediction.get("unsupported_dates", 0))
        schema_invalid += int(prediction.get("schema_valid") is not True)
        _accumulate_multilabel(format_counts, expected["formats"], output["formats"])
        _accumulate_multilabel(
            audience_counts,
            expected["audience_tags"],
            output["audience_tags"],
        )
    return NormalizationEvaluation(
        total=total,
        locked_facts_preserved=locked_matches / total,
        invented_url_count=invented_urls,
        unsupported_date_count=unsupported_dates,
        primary_kind_accuracy=kind_matches / total,
        formats_f1=_f1(*format_counts),
        audience_tags_f1=_f1(*audience_counts),
        schema_invalid_count=schema_invalid,
    )


def _accumulate_multilabel(counts, expected, predicted):
    expected_values = set(expected)
    predicted_values = set(predicted)
    counts[0] += len(expected_values & predicted_values)
    counts[1] += len(predicted_values - expected_values)
    counts[2] += len(expected_values - predicted_values)


def _f1(true_positive, false_positive, false_negative):
    denominator = 2 * true_positive + false_positive + false_negative
    return (2 * true_positive / denominator) if denominator else 1.0
