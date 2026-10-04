from django.core.management.base import BaseCommand, CommandError

from ingestion.models import NormalizationStatus, SourceRecord
from ingestion.normalization import SOURCE_POLICIES, NormalizationService
from ingestion.schemas import SourceDocument
from ingestion.services import RunSourceImport


class Command(BaseCommand):
    help = "Re-run V3 normalization for rejected records or after policy/model changes."

    def add_arguments(self, parser):
        parser.add_argument("--source", help="Limit to one source adapter key")
        parser.add_argument(
            "--all",
            action="store_true",
            help="Reprocess accepted records too (default: rejected records only)",
        )
        parser.add_argument(
            "--force-cache-bypass",
            action="store_true",
            help="Call the configured models even when an accepted cache entry exists",
        )

    def handle(self, *args, **options):
        records = SourceRecord.objects.select_related("source", "opportunity").order_by("pk")
        if options["source"]:
            records = records.filter(source__adapter_key=options["source"])
            if not records.exists():
                raise CommandError("No source records matched that adapter key")
        if not options["all"]:
            records = records.filter(normalization_status=NormalizationStatus.REJECTED)

        selected = list(records)
        target_keys = {
            (record.source_id, record.source_entity_id or record.external_id)
            for record in selected
        }
        source_ids = {source_id for source_id, _entity_id in target_keys}
        expanded = SourceRecord.objects.select_related("source", "opportunity").filter(
            source_id__in=source_ids
        )
        groups = {}
        for record in expanded:
            key = (record.source_id, record.source_entity_id or record.external_id)
            if key in target_keys:
                groups.setdefault(key, []).append(record)

        normalizer = NormalizationService(bypass_cache=options["force_cache_bypass"])
        accepted = rejected = 0
        for source_id in sorted(source_ids):
            source_groups = [
                (key, group) for key, group in groups.items() if key[0] == source_id
            ]
            if not source_groups:
                continue
            source = source_groups[0][1][0].source
            runner = RunSourceImport(
                source,
                normalizer=normalizer,
                geocoder=False,
                duplicate_checker=False,
                deduplication_embedder=False,
            )
            if not runner._acquire_lock():
                raise CommandError(f"Another import is already running for {source.adapter_key}")
            candidates = []
            successful_groups = {}
            try:
                if options["all"]:
                    documents = [
                        _document_from_record(record)
                        for _key, group in source_groups
                        for record in group
                    ]
                    candidates, _seen_ids, successful_groups, counts = (
                        runner._normalize_documents(documents)
                    )
                    accepted += counts["succeeded"]
                    rejected += counts["failed"]
                else:
                    for (_source_id, entity_id), group in sorted(source_groups):
                        documents = [_document_from_record(record) for record in group]
                        documents.sort(
                            key=lambda document: (
                                not document.source_language.lower().startswith("en"),
                                -len(document.readable_text),
                                document.external_id,
                            )
                        )
                        document = documents[0]
                        primary_record = next(
                            record
                            for record in group
                            if record.external_id == document.external_id
                        )
                        outcome = normalizer.normalize(document, source_record=primary_record)
                        record_ids = [record.pk for record in group]
                        if not outcome.accepted:
                            SourceRecord.objects.filter(pk__in=record_ids).update(
                                normalization_status=NormalizationStatus.REJECTED
                            )
                            rejected += 1
                            continue

                        canonical_external_id = (
                            f"entity:{entity_id}"
                            if document.source_entity_id
                            else document.external_id
                        )
                        candidate = outcome.envelope.candidate.model_copy(
                            update={"external_id": canonical_external_id}
                        )
                        normalized_data = candidate.model_dump(mode="json")
                        provenance = {
                            item.field: item.model_dump(mode="json")
                            for item in outcome.envelope.provenance
                        }
                        SourceRecord.objects.filter(pk__in=record_ids).update(
                            policy_version=document.policy_version,
                            normalization_status=NormalizationStatus.SUCCEEDED,
                            normalized_data=normalized_data,
                            field_provenance=provenance,
                        )
                        candidates.append(candidate)
                        successful_groups[canonical_external_id] = group
                        accepted += 1

                if candidates:
                    runner._apply(
                        candidates,
                        {candidate.external_id for candidate in candidates},
                        embeddings={},
                        manage_legacy_lifecycle=False,
                        mark_source_success=False,
                    )
                    runner._link_source_records(successful_groups)
            finally:
                runner._release_lock()

        self.stdout.write(
            self.style.SUCCESS(f"Accepted {accepted} entities; rejected {rejected} entities")
        )


def _document_from_record(record):
    policy = SOURCE_POLICIES.get(record.parser_key)
    return SourceDocument(
        external_id=record.external_id,
        source_entity_id=record.source_entity_id,
        source_language=record.source_language,
        source_url=record.source_url,
        source_updated_at=record.source_updated_at,
        raw_payload=record.raw_payload,
        readable_text=record.readable_text,
        structured_values=record.structured_values,
        allowed_urls=record.allowed_urls,
        parser_key=record.parser_key,
        parser_version=record.parser_version,
        policy_version=policy.version if policy else record.policy_version,
        normalization_mode="source_specific" if policy else "generic",
    )
