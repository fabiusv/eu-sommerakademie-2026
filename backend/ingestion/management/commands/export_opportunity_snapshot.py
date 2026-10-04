from __future__ import annotations

import gzip
import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from ingestion.models import Source
from ingestion.schemas import OpportunityCandidate
from opportunities.models import Opportunity, PublicationStatus


class Command(BaseCommand):
    help = "Export one source's published opportunities as a portable JSON snapshot"

    def add_arguments(self, parser):
        parser.add_argument("--source", required=True, dest="source_key")
        parser.add_argument("--output", required=True)

    def handle(self, *args, **options):
        try:
            source = Source.objects.get(adapter_key=options["source_key"])
        except Source.DoesNotExist as exc:
            raise CommandError(f"Unknown source: {options['source_key']}") from exc

        records = [
            opportunity_to_candidate(opportunity).model_dump(mode="json")
            for opportunity in Opportunity.objects.filter(
                source=source,
                status=PublicationStatus.PUBLISHED,
                last_seen_at=source.last_success_at,
            ).order_by("external_id")
        ]
        if not records:
            raise CommandError(f"No published opportunities found for {source.adapter_key}")

        payload = {
            "version": 1,
            "source": source.adapter_key,
            "generated_at": timezone.now().isoformat(),
            "records": records,
        }
        output_path = Path(options["output"]).expanduser().resolve()
        output_path.parent.mkdir(parents=True, exist_ok=True)
        if output_path.suffix == ".gz":
            with gzip.open(output_path, "wt", encoding="utf-8") as snapshot_file:
                json.dump(payload, snapshot_file, ensure_ascii=False, separators=(",", ":"))
        else:
            output_path.write_text(
                json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
                encoding="utf-8",
            )

        self.stdout.write(
            self.style.SUCCESS(
                f"Exported {len(records)} {source.adapter_key} opportunities to {output_path}"
            )
        )


def opportunity_to_candidate(opportunity: Opportunity) -> OpportunityCandidate:
    return OpportunityCandidate(
        external_id=opportunity.external_id,
        source_entity_id=opportunity.source_entity_id,
        kind=opportunity.kind,
        formats=opportunity.formats,
        funding_type=opportunity.funding_type,
        # Classification rows are database-local; preserve the resolved kind only.
        kind_classification_id=None,
        title=opportunity.title,
        description=opportunity.description,
        language=opportunity.language,
        organizer_name=opportunity.organizer_name,
        audience_tags=opportunity.audience_tags,
        age_groups=opportunity.age_groups,
        minimum_age=opportunity.minimum_age,
        maximum_age=opportunity.maximum_age,
        eligibility_summary=opportunity.eligibility_summary,
        starts_at=opportunity.starts_at,
        starts_at_precision=opportunity.starts_at_precision,
        ends_at=opportunity.ends_at,
        application_deadline_at=opportunity.application_deadline_at,
        application_deadline_at_precision=opportunity.application_deadline_at_precision,
        temporal_timezone=opportunity.temporal_timezone,
        participation_mode=opportunity.participation_mode,
        country_code=opportunity.country_code,
        venue_name=opportunity.venue_name,
        city=opportunity.city,
        address=opportunity.address,
        action_kind=opportunity.action_kind,
        action_url=opportunity.action_url,
        source_url=opportunity.source_url,
        image_url=opportunity.image_url,
        source_updated_at=opportunity.source_updated_at,
        raw_payload=opportunity.raw_payload,
    )
