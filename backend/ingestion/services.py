from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from django.conf import settings
from django.db import close_old_connections, connection, connections, transaction
from django.db.models import Count, F
from django.utils import timezone
from pydantic import ValidationError

from ingestion.adapters import get_adapter
from ingestion.geocoding import configured_geocoder, enrich_opportunity
from ingestion.importer import GenericImporter
from ingestion.models import (
    ImportRun,
    ImportRunStatus,
    NormalizationStatus,
    Source,
    SourceRecord,
    SourceRecordStatus,
)
from ingestion.normalization import SOURCE_POLICIES, NormalizationService
from ingestion.schemas import OpportunityCandidate
from interactions.models import Bookmark, Interaction
from opportunities.deduplication import DuplicateChecker, OpportunityDeduplicationEmbedder
from opportunities.deduplication.normalization import normalized_url_hash
from opportunities.models import (
    DuplicateDecision,
    DuplicateDecisionOutcome,
    DuplicateStatus,
    GeocodingStatus,
    Opportunity,
    PublicationStatus,
)

logger = logging.getLogger(__name__)


def _has_mergeable_fact(value) -> bool:
    return value is not None and value not in ("", [], {})


def _best_record_with_fact(records, candidates, field, rank):
    available = [
        record for record in records if _has_mergeable_fact(getattr(candidates[record.pk], field))
    ]
    return min(available, key=lambda record: rank(record, field)) if available else None


@dataclass(frozen=True)
class ImportOutcome:
    run: ImportRun
    skipped: bool = False


class RunSourceImport:
    def __init__(
        self,
        source: Source,
        *,
        adapter=None,
        geocoder=None,
        opportunity_kind_classifier=None,
        normalizer=None,
        duplicate_checker=None,
        deduplication_embedder=None,
    ):
        self.source = source
        self.adapter = adapter
        self.geocoder = geocoder if geocoder is not None else configured_geocoder()
        self.opportunity_kind_classifier = opportunity_kind_classifier
        self.normalizer = NormalizationService() if normalizer is None else normalizer
        self.duplicate_checker = (
            DuplicateChecker() if duplicate_checker is None else duplicate_checker
        )
        self.deduplication_embedder = (
            OpportunityDeduplicationEmbedder()
            if deduplication_embedder is None and self.duplicate_checker is not False
            else deduplication_embedder
        )
        self.lock_key = f"civileu:source:{source.pk}"

    def execute(self) -> ImportOutcome:
        run = ImportRun.objects.create(
            source=self.source,
            status=ImportRunStatus.RUNNING,
            started_at=timezone.now(),
        )
        if not self._acquire_lock():
            run.status = ImportRunStatus.SKIPPED
            run.finished_at = timezone.now()
            run.error_summary = "Another import is already running for this source"
            run.save(update_fields=("status", "finished_at", "error_summary"))
            return ImportOutcome(run=run, skipped=True)

        try:
            if self.adapter is None:
                adapter_class = get_adapter(self.source.adapter_key)
                self.adapter = adapter_class(self.source)
            importer = GenericImporter(
                self.adapter,
                opportunity_kind_classifier=self.opportunity_kind_classifier,
            )
            batch = importer.fetch_candidates()
            run.records_received = batch.expected
            run.save(update_fields=("records_received",))
            candidates = batch.candidates
            seen_ids = batch.seen_ids
            source_record_groups = {}
            if batch.document_pipeline:
                (
                    candidates,
                    seen_ids,
                    source_record_groups,
                    normalization_counts,
                ) = self._normalize_documents(batch.documents, progress_run=run)
                run.normalizations_succeeded = normalization_counts["succeeded"]
                run.normalizations_cached = normalization_counts["cached"]
                run.normalizations_failed = normalization_counts["failed"]
                run.normalization_attempts = normalization_counts["attempts"]
            embedding_batch = None
            if self.deduplication_embedder is not False:
                embedding_batch = self.deduplication_embedder.embed_candidates(candidates)
                run.embeddings_succeeded = embedding_batch.succeeded
                run.embeddings_cached = embedding_batch.cached
                run.embeddings_failed = embedding_batch.failed
            counters, opportunity_ids = self._apply(
                candidates,
                seen_ids,
                embeddings=(
                    {
                        candidate.external_id: embedded
                        for candidate, embedded in zip(
                            candidates,
                            embedding_batch.results,
                            strict=True,
                        )
                    }
                    if embedding_batch
                    else {}
                ),
                manage_legacy_lifecycle=not batch.document_pipeline,
            )
            if batch.document_pipeline:
                self._link_source_records(source_record_groups)
            run.opportunities_created = counters["created"]
            run.opportunities_updated = counters["updated"]
            run.records_unchanged = counters["unchanged"]
            run.records_rejected = batch.rejected + run.normalizations_failed
            run.records_missing = (
                normalization_counts["missing"]
                if batch.document_pipeline
                else counters["missing"]
            )
            run.classifications_succeeded = batch.classifications_succeeded
            run.classifications_cached = batch.classifications_cached
            run.classifications_failed = batch.classifications_failed

            if self.geocoder:
                for opportunity in Opportunity.objects.filter(pk__in=opportunity_ids):
                    status = enrich_opportunity(opportunity, self.geocoder)
                    if status == GeocodingStatus.SUCCEEDED:
                        run.geocoding_succeeded += 1
                    elif status == GeocodingStatus.NO_MATCH:
                        run.geocoding_no_match += 1
                    elif status == GeocodingStatus.RETRYABLE_FAILURE:
                        run.geocoding_failed += 1
                    if status is not None and self.duplicate_checker is not False:
                        self.duplicate_checker.check_and_apply(opportunity)

            if self.duplicate_checker is not False:
                duplicate_counts = dict(
                    Opportunity.objects.filter(pk__in=opportunity_ids)
                    .values_list("duplicate_status")
                    .annotate(total=Count("pk"))
                )
                run.duplicates_linked = duplicate_counts.get(DuplicateStatus.DUPLICATE, 0)
                run.duplicates_uncertain = duplicate_counts.get(DuplicateStatus.UNCERTAIN, 0)

            run.status = ImportRunStatus.SUCCEEDED
            run.finished_at = timezone.now()
            run.save()
            return ImportOutcome(run=run)
        except KeyboardInterrupt:
            run.status = ImportRunStatus.FAILED
            run.finished_at = timezone.now()
            run.error_summary = "Import interrupted"
            run.save()
            logger.warning("Import interrupted for source %s", self.source.adapter_key)
            raise
        except Exception as exc:
            run.status = ImportRunStatus.FAILED
            run.finished_at = timezone.now()
            run.error_summary = str(exc)[:4000]
            run.save()
            logger.exception("Import failed for source %s", self.source.adapter_key)
            raise
        finally:
            self._release_lock()

    @transaction.atomic
    def _apply(
        self,
        candidates,
        seen_ids: set[str],
        *,
        embeddings,
        manage_legacy_lifecycle: bool = True,
        mark_source_success: bool = True,
    ):
        now = timezone.now()
        existing = {
            opportunity.external_id: opportunity
            for opportunity in Opportunity.objects.select_for_update().filter(source=self.source)
        }
        for record in SourceRecord.objects.filter(
            source=self.source,
            opportunity__isnull=False,
        ).select_related("opportunity"):
            canonical_external_id = (
                f"entity:{record.source_entity_id}"
                if record.source_entity_id
                else record.external_id
            )
            existing[canonical_external_id] = record.opportunity
        counters = {"created": 0, "updated": 0, "unchanged": 0, "missing": 0}
        touched_ids: list[int] = []
        canonical_fields = (
            "source_entity_id",
            "kind",
            "formats",
            "funding_type",
            "kind_classification_id",
            "title",
            "description",
            "language",
            "organizer_name",
            "audience_tags",
            "age_groups",
            "minimum_age",
            "maximum_age",
            "eligibility_summary",
            "starts_at",
            "starts_at_precision",
            "ends_at",
            "application_deadline_at",
            "application_deadline_at_precision",
            "temporal_timezone",
            "participation_mode",
            "country_code",
            "venue_name",
            "city",
            "address",
            "action_kind",
            "action_url",
            "source_url",
            "source_url_hash",
            "action_url_hash",
            "image_url",
            "source_updated_at",
            "raw_payload",
            "deduplication_embedding_id",
        )
        for candidate in candidates:
            values = candidate.model_dump(mode="python")
            values["action_url"] = str(values["action_url"])
            values["source_url"] = str(values["source_url"])
            values["image_url"] = str(values["image_url"]) if values["image_url"] else None
            external_id = values.pop("external_id")
            values["source_url_hash"] = normalized_url_hash(values["source_url"])
            values["action_url_hash"] = normalized_url_hash(values["action_url"])
            embedded = embeddings.get(external_id)
            values["deduplication_embedding_id"] = (
                embedded.result.pk if embedded and embedded.result else None
            )
            opportunity = existing.get(external_id)
            if opportunity is None:
                opportunity = Opportunity.objects.create(
                    source=self.source,
                    external_id=external_id,
                    last_seen_at=now,
                    **values,
                )
                counters["created"] += 1
                needs_duplicate_check = True
            else:
                changed = any(
                    getattr(opportunity, field) != values[field] for field in canonical_fields
                )
                for field in canonical_fields:
                    setattr(opportunity, field, values[field])
                opportunity.last_seen_at = now
                opportunity.consecutive_missing_syncs = 0
                opportunity.status = PublicationStatus.PUBLISHED
                opportunity.save(
                    update_fields=canonical_fields
                    + (
                        "last_seen_at",
                        "consecutive_missing_syncs",
                        "status",
                        "updated_at",
                    )
                )
                counters["updated" if changed else "unchanged"] += 1
                needs_duplicate_check = changed or not opportunity.duplicate_checked_at
            touched_ids.append(opportunity.pk)
            if needs_duplicate_check and self.duplicate_checker is not False:
                self.duplicate_checker.check_and_apply(opportunity)

        if manage_legacy_lifecycle:
            Opportunity.objects.filter(source=self.source, external_id__in=seen_ids).update(
                last_seen_at=now, consecutive_missing_syncs=0
            )
            missing = Opportunity.objects.filter(source=self.source).exclude(
                external_id__in=seen_ids
            )
            counters["missing"] = missing.count()
            missing.update(consecutive_missing_syncs=F("consecutive_missing_syncs") + 1)
            Opportunity.objects.filter(
                source=self.source, consecutive_missing_syncs__gte=3
            ).update(status=PublicationStatus.WITHDRAWN)
        self._promote_active_duplicates()
        if mark_source_success:
            self.source.last_success_at = now
            self.source.save(update_fields=("last_success_at", "updated_at"))
        return counters, touched_ids

    def _normalize_documents(self, documents, *, progress_run=None):
        now = timezone.now()
        records = {}
        for document in documents:
            record, _ = SourceRecord.objects.update_or_create(
                source=self.source,
                external_id=document.external_id,
                defaults={
                    "source_entity_id": document.source_entity_id,
                    "source_language": document.source_language,
                    "source_url": str(document.source_url),
                    "source_updated_at": document.source_updated_at,
                    "parser_key": document.parser_key,
                    "parser_version": document.parser_version,
                    "policy_version": document.policy_version,
                    "document_hash": document.document_hash,
                    "raw_payload": document.raw_payload,
                    "readable_text": document.readable_text,
                    "structured_values": document.structured_values,
                    "allowed_urls": [str(url) for url in document.allowed_urls],
                    "normalization_status": NormalizationStatus.PENDING,
                    "status": SourceRecordStatus.PUBLISHED,
                    "last_seen_at": now,
                    "consecutive_missing_syncs": 0,
                },
            )
            records[document.external_id] = record

        missing = SourceRecord.objects.filter(source=self.source).exclude(
            external_id__in=records
        )
        missing_count = missing.count()
        missing.update(consecutive_missing_syncs=F("consecutive_missing_syncs") + 1)
        SourceRecord.objects.filter(
            source=self.source,
            consecutive_missing_syncs__gte=3,
        ).update(status=SourceRecordStatus.WITHDRAWN, is_primary=False)

        grouped = {}
        for document in documents:
            key = document.source_entity_id or document.external_id
            grouped.setdefault(key, []).append(document)

        candidates = []
        seen_ids = set()
        source_record_groups = {}
        counts = {
            "succeeded": 0,
            "cached": 0,
            "failed": 0,
            "attempts": 0,
            "missing": missing_count,
        }
        group_items = sorted(grouped.items())
        if group_items and not connection.in_atomic_block:
            worker_count = min(settings.NORMALIZATION_MAX_WORKERS, len(group_items))
            executor = ThreadPoolExecutor(
                max_workers=worker_count,
                thread_name_prefix="normalization",
            )
            results = executor.map(
                lambda item: self._normalize_group_in_worker(item, records),
                group_items,
            )
        else:
            executor = None
            results = map(
                lambda item: self._normalize_group(item, records),
                group_items,
            )
        try:
            for position, result in enumerate(results, start=1):
                canonical_external_id, group_records, outcome = result
                counts["attempts"] += outcome.attempts
                counts["cached"] += outcome.cached
                if outcome.accepted:
                    candidate = outcome.envelope.candidate.model_copy(
                        update={"external_id": canonical_external_id}
                    )
                    candidates.append(candidate)
                    seen_ids.add(canonical_external_id)
                    source_record_groups[canonical_external_id] = group_records
                    normalized_data = candidate.model_dump(mode="json")
                    provenance = {
                        item.field: item.model_dump(mode="json")
                        for item in outcome.envelope.provenance
                    }
                    for record in group_records:
                        record.normalization_status = NormalizationStatus.SUCCEEDED
                        record.normalized_data = normalized_data
                        record.field_provenance = provenance
                        record.save(
                            update_fields=(
                                "normalization_status",
                                "normalized_data",
                                "field_provenance",
                                "updated_at",
                            )
                        )
                    counts["succeeded"] += 1
                else:
                    for record in group_records:
                        record.normalization_status = NormalizationStatus.REJECTED
                        record.normalized_data = {}
                        record.field_provenance = {}
                        record.save(
                            update_fields=(
                                "normalization_status",
                                "normalized_data",
                                "field_provenance",
                                "updated_at",
                            )
                        )
                        if record.opportunity_id:
                            seen_ids.add(record.opportunity.external_id)
                    counts["failed"] += 1
                if progress_run is not None:
                    ImportRun.objects.filter(pk=progress_run.pk).update(
                        normalizations_succeeded=counts["succeeded"],
                        normalizations_cached=counts["cached"],
                        normalizations_failed=counts["failed"],
                        normalization_attempts=counts["attempts"],
                    )
                logger.info(
                    "Normalized source entity %s/%s for %s: %s",
                    position,
                    len(group_items),
                    self.source.adapter_key,
                    "accepted" if outcome.accepted else "rejected",
                )
        finally:
            if executor is not None:
                executor.shutdown(wait=True, cancel_futures=True)
        return candidates, seen_ids, source_record_groups, counts

    def _normalize_group_in_worker(self, item, records):
        close_old_connections()
        try:
            return self._normalize_group(item, records)
        finally:
            connections.close_all()

    def _normalize_group(self, item, records):
        _entity_id, localized_documents = item
        localized_documents.sort(
            key=lambda item: (
                not item.source_language.lower().startswith("en"),
                -len(item.readable_text),
                item.external_id,
            )
        )
        document = localized_documents[0]
        group_records = [records[item.external_id] for item in localized_documents]
        canonical_external_id = (
            f"entity:{document.source_entity_id}"
            if document.source_entity_id
            else document.external_id
        )
        outcome = self.normalizer.normalize(
            document,
            source_record=records[document.external_id],
        )
        return canonical_external_id, group_records, outcome

    @transaction.atomic
    def _link_source_records(self, source_record_groups):
        affected = set()
        shadows = []
        for external_id, records in source_record_groups.items():
            opportunity = Opportunity.objects.filter(
                source=self.source, external_id=external_id
            ).first()
            if opportunity is None:
                opportunity = next(
                    (record.opportunity for record in records if record.opportunity_id),
                    None,
                )
            if opportunity is None:
                raise RuntimeError(f"Normalized entity {external_id} has no canonical opportunity")
            canonical = opportunity.canonical_opportunity
            SourceRecord.objects.filter(pk__in=[record.pk for record in records]).update(
                opportunity=canonical,
                is_primary=False,
            )
            affected.add(canonical.pk)
            if canonical.pk != opportunity.pk:
                shadows.append((opportunity, canonical))
        for shadow, canonical in shadows:
            for bookmark in shadow.bookmarks.select_related("user"):
                if Bookmark.objects.filter(
                    user_id=bookmark.user_id,
                    opportunity=canonical,
                ).exists():
                    bookmark.delete()
                else:
                    bookmark.opportunity = canonical
                    bookmark.save(update_fields=("opportunity",))
            Interaction.objects.filter(opportunity=shadow).update(opportunity=canonical)
            Opportunity.objects.filter(duplicate_of=shadow).update(duplicate_of=canonical)
            DuplicateDecision.objects.filter(opportunity=shadow).update(opportunity=canonical)
            DuplicateDecision.objects.filter(matched_opportunity=shadow).update(
                matched_opportunity=canonical
            )
            shadow.delete()
        for opportunity in Opportunity.objects.filter(pk__in=affected):
            self._merge_canonical(opportunity)

        linked = Opportunity.objects.filter(source_records__source=self.source).distinct()
        for opportunity in linked:
            if opportunity.source_records.filter(status=SourceRecordStatus.PUBLISHED).exists():
                self._merge_canonical(opportunity)
            else:
                opportunity.status = PublicationStatus.WITHDRAWN
                opportunity.save(update_fields=("status", "updated_at"))

    def _merge_canonical(self, opportunity):
        records = list(
            opportunity.source_records.filter(
                status=SourceRecordStatus.PUBLISHED,
                normalization_status=NormalizationStatus.SUCCEEDED,
            ).select_related("source")
        )
        if not records:
            return

        def record_rank(record, field="title"):
            policy = SOURCE_POLICIES.get(record.parser_key)
            evidence = record.field_provenance.get(field, {})
            origin_rank = {"EXPLICIT": 2, "TRANSLATED": 1, "INFERRED": 0}.get(
                evidence.get("origin"), 0
            )
            timestamp = record.source_updated_at.timestamp() if record.source_updated_at else 0
            return (
                -(policy.trust_priority if policy else 0),
                -origin_rank,
                -float(evidence.get("confidence", 0)),
                -timestamp,
                record.pk,
            )

        primary = min(records, key=record_rank)
        SourceRecord.objects.filter(opportunity=opportunity, is_primary=True).update(
            is_primary=False
        )
        primary.is_primary = True
        primary.save(update_fields=("is_primary", "updated_at"))
        candidates = {
            record.pk: OpportunityCandidate.model_validate(record.normalized_data)
            for record in records
        }
        primary_candidate = candidates[primary.pk]
        merged = primary_candidate.model_dump(mode="python")
        text_fields = ("title", "description")
        merge_fields = (
            "kind",
            "formats",
            "funding_type",
            "organizer_name",
            "audience_tags",
            "age_groups",
            "minimum_age",
            "maximum_age",
            "eligibility_summary",
            "temporal_timezone",
            "participation_mode",
            "country_code",
            "venue_name",
            "city",
            "address",
            "action_kind",
            "action_url",
            "source_url",
            "image_url",
            "source_updated_at",
        )
        for field in merge_fields:
            records_with_fact = [
                record
                for record in records
                if _has_mergeable_fact(getattr(candidates[record.pk], field))
            ]
            if not records_with_fact:
                continue
            selected = min(records_with_fact, key=lambda record: record_rank(record, field))
            merged[field] = getattr(candidates[selected.pk], field)

        starts_record = _best_record_with_fact(records, candidates, "starts_at", record_rank)
        if starts_record:
            for field in ("starts_at", "starts_at_precision", "ends_at"):
                merged[field] = getattr(candidates[starts_record.pk], field)
        deadline_record = _best_record_with_fact(
            records,
            candidates,
            "application_deadline_at",
            record_rank,
        )
        if deadline_record:
            for field in (
                "application_deadline_at",
                "application_deadline_at_precision",
            ):
                merged[field] = getattr(candidates[deadline_record.pk], field)
        if merged["kind"] != "FUNDING":
            merged["funding_type"] = None
        try:
            merged_candidate = OpportunityCandidate.model_validate(merged)
        except ValidationError:
            # Every individual record has already passed deterministic validation.
            # If independently selected facts conflict, the atomic primary record
            # is the safe deterministic fallback.
            merged_candidate = primary_candidate

        fields_to_apply = (
            *text_fields,
            *merge_fields,
            "starts_at",
            "starts_at_precision",
            "ends_at",
            "application_deadline_at",
            "application_deadline_at_precision",
        )
        for field in fields_to_apply:
            value = getattr(merged_candidate, field)
            if field in {"action_url", "source_url", "image_url"}:
                value = str(value) if value else None
            setattr(opportunity, field, value)
        opportunity.language = "en"
        opportunity.source_url_hash = normalized_url_hash(opportunity.source_url)
        opportunity.action_url_hash = normalized_url_hash(opportunity.action_url)
        opportunity.status = PublicationStatus.PUBLISHED
        opportunity.save()

    def _promote_active_duplicates(self) -> None:
        withdrawn_roots = Opportunity.objects.filter(
            source=self.source,
            status=PublicationStatus.WITHDRAWN,
            duplicate_of__isnull=True,
        ).prefetch_related("duplicate_records")
        for root in withdrawn_roots:
            replacement = (
                root.duplicate_records.filter(status=PublicationStatus.PUBLISHED)
                .order_by("pk")
                .first()
            )
            if replacement is None:
                continue
            root.duplicate_records.exclude(pk=replacement.pk).update(duplicate_of=replacement)
            replacement.duplicate_of = None
            replacement.duplicate_status = DuplicateStatus.UNIQUE
            replacement.save(update_fields=("duplicate_of", "duplicate_status", "updated_at"))
            root.duplicate_of = replacement
            root.duplicate_status = DuplicateStatus.DUPLICATE
            root.duplicate_checked_at = timezone.now()
            root.save(
                update_fields=(
                    "duplicate_of",
                    "duplicate_status",
                    "duplicate_checked_at",
                    "updated_at",
                )
            )
            DuplicateDecision.objects.create(
                opportunity=root,
                matched_opportunity=replacement,
                algorithm_version=self.duplicate_checker.policy.algorithm_version,
                outcome=DuplicateDecisionOutcome.MATCHED,
                evidence_coverage=1,
                features={"reason": "active_duplicate_promoted_after_canonical_withdrawal"},
            )

    def _acquire_lock(self) -> bool:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_try_advisory_lock(hashtext(%s))", [self.lock_key])
            return bool(cursor.fetchone()[0])

    def _release_lock(self) -> None:
        with connection.cursor() as cursor:
            cursor.execute("SELECT pg_advisory_unlock(hashtext(%s))", [self.lock_key])
