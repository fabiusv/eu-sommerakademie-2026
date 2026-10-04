from __future__ import annotations

import gzip
import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from pydantic import ValidationError

from ingestion.html import discovered_urls, plain_text
from ingestion.models import Source
from ingestion.schemas import SourceDocument
from ingestion.services import RunSourceImport


class SnapshotAdapter:
    def __init__(self, source: Source, records: list[SourceDocument]):
        self.source = source
        self.records = records

    def fetch_records(self) -> tuple[int, list[SourceDocument]]:
        return len(self.records), self.records

    @staticmethod
    def external_id(record: SourceDocument) -> str:
        return record.external_id

    @staticmethod
    def to_document(record: SourceDocument) -> SourceDocument:
        return record


class Command(BaseCommand):
    help = "Import a portable opportunity snapshot without contacting its upstream source"

    def add_arguments(self, parser):
        parser.add_argument("snapshot")
        parser.add_argument(
            "--limit-entities",
            type=int,
            help="Import only the first N source entities, including all translations",
        )

    def handle(self, *args, **options):
        snapshot_path = Path(options["snapshot"]).expanduser().resolve()
        try:
            payload = read_snapshot(snapshot_path)
            if payload.get("version") != 1:
                raise ValueError("unsupported snapshot version")
            source_key = payload["source"]
            raw_records = payload["records"]
            if not isinstance(source_key, str) or not isinstance(raw_records, list):
                raise ValueError("invalid source or records value")
            records = [snapshot_document(source_key, record) for record in raw_records]
            limit_entities = options["limit_entities"]
            if limit_entities is not None:
                if limit_entities < 1:
                    raise ValueError("limit-entities must be positive")
                entity_ids = list(
                    dict.fromkeys(
                        record.source_entity_id or record.external_id for record in records
                    )
                )
                selected = set(entity_ids[:limit_entities])
                records = [
                    record
                    for record in records
                    if (record.source_entity_id or record.external_id) in selected
                ]
        except (
            OSError,
            json.JSONDecodeError,
            KeyError,
            TypeError,
            ValueError,
            ValidationError,
        ) as exc:
            raise CommandError(f"Invalid opportunity snapshot: {exc}") from exc

        try:
            source = Source.objects.get(adapter_key=source_key, enabled=True)
        except Source.DoesNotExist as exc:
            raise CommandError(f"No enabled source configured for {source_key}") from exc

        outcome = RunSourceImport(
            source,
            adapter=SnapshotAdapter(source, records),
            geocoder=False,
            opportunity_kind_classifier=False,
            deduplication_embedder=False,
        ).execute()
        self.stdout.write(
            self.style.SUCCESS(
                f"{source.adapter_key}: {outcome.run.status} "
                f"({outcome.run.records_received} received, "
                f"{outcome.run.opportunities_created} created, "
                f"{outcome.run.opportunities_updated} updated)"
            )
        )


def read_snapshot(path: Path) -> dict[str, object]:
    if path.suffix == ".gz":
        with gzip.open(path, "rt", encoding="utf-8") as snapshot_file:
            return json.load(snapshot_file)
    return json.loads(path.read_text(encoding="utf-8"))


def snapshot_document(source_key: str, record: object) -> SourceDocument:
    if not isinstance(record, dict):
        raise ValueError("snapshot record must be an object")
    required = {"external_id", "language", "source_url", "raw_payload", "title"}
    if not required <= record.keys():
        raise ValueError("snapshot record is missing required fields")
    known_policy = {
        "eu_youth_events.v1": ("eyp-reader-v3.1", "eyp-v3.1"),
        "eurodesk_learning.v1": ("eurodesk-reader-v3.1", "eurodesk-v3.1"),
    }.get(source_key)
    locked_fields = {
        "starts_at",
        "starts_at_precision",
        "ends_at",
        "application_deadline_at",
        "application_deadline_at_precision",
        "temporal_timezone",
        "action_kind",
        "action_url",
        "image_url",
    }
    if source_key == "eu_youth_events.v1":
        locked_fields |= {"participation_mode", "country_code"}
    locked = {field: record.get(field) for field in locked_fields}
    defaults = {}
    if source_key == "eurodesk_learning.v1":
        defaults = {
            # V2 snapshots contain previously inferred location fields. They are not
            # source-owned facts, so V3 starts neutral and lets the reviewed policy
            # infer them from the cleaned source document with evidence.
            "participation_mode": "UNSPECIFIED",
            "country_code": None,
        }
    source_fields = {
        field: record.get(field)
        for field in ("title", "organizer_name", "venue_name", "city", "address")
    }
    raw_payload = record["raw_payload"]
    source_language = record["language"]
    if isinstance(raw_payload, dict) and isinstance(raw_payload.get("language"), str):
        source_language = raw_payload["language"]
    readable_text = "\n\n".join(
        text
        for field in ("title", "summary", "description")
        if (text := plain_text(record.get(field)))
    )
    source_url = str(record["source_url"])
    explicit_urls = [source_url]
    # Keep this explicit rather than accepting arbitrary URLs from normalized fields.
    for field in ("action_url", "image_url"):
        if record.get(field):
            explicit_urls.append(str(record[field]))
    raw_html = raw_payload.get("raw_html", "") if isinstance(raw_payload, dict) else ""
    allowed_urls = list(
        dict.fromkeys(
            [
                *explicit_urls,
                *discovered_urls(str(record.get("description") or ""), source_url),
                *discovered_urls(str(raw_html), source_url),
            ]
        )
    )
    parser_version, policy_version = known_policy or (
        "snapshot-reader-v1",
        "snapshot-generic-v1",
    )
    return SourceDocument(
        external_id=str(record["external_id"]),
        source_entity_id=record.get("source_entity_id"),
        source_language=str(source_language),
        source_url=source_url,
        source_updated_at=record.get("source_updated_at"),
        raw_payload=raw_payload,
        readable_text=readable_text,
        structured_values={
            "locked": locked,
            "defaults": defaults,
            "source_fields": source_fields,
        },
        allowed_urls=allowed_urls,
        parser_key=source_key,
        parser_version=parser_version,
        policy_version=policy_version,
        normalization_mode="source_specific" if known_policy else "generic",
    )
