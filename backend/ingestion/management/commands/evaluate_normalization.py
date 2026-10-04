import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from ingestion.evaluation import evaluate_predictions

DEFAULT_LABELS = Path(__file__).resolve().parents[3] / "tests/fixtures/v3_normalization_labels.json"


class Command(BaseCommand):
    help = "Evaluate V3 normalization predictions against the labelled multilingual set."

    def add_arguments(self, parser):
        parser.add_argument("predictions")
        parser.add_argument("--labels", default=str(DEFAULT_LABELS))

    def handle(self, *args, **options):
        try:
            labels_payload = json.loads(Path(options["labels"]).read_text())
            predictions_payload = json.loads(Path(options["predictions"]).read_text())
            metrics = evaluate_predictions(
                labels_payload["records"],
                predictions_payload["records"],
            )
        except (OSError, ValueError, KeyError, TypeError, json.JSONDecodeError) as exc:
            raise CommandError(f"Invalid normalization evaluation input: {exc}") from exc
        self.stdout.write(json.dumps(metrics.__dict__, indent=2, sort_keys=True))
        if not metrics.release_accepted:
            raise CommandError("V3 normalization release thresholds were not met")
        self.stdout.write(self.style.SUCCESS("V3 normalization release thresholds met"))
