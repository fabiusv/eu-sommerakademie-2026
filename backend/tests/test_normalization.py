from __future__ import annotations

from datetime import UTC, datetime, timedelta
from threading import Barrier, Lock

import pytest
from django.core.management import call_command
from django.db import connection
from pydantic import ValidationError

import ingestion.management.commands.reprocess_source_records as reprocess_command
from ingestion.models import (
    ImportRunStatus,
    NormalizationAttempt,
    NormalizationStatus,
    Source,
    SourceRecord,
)
from ingestion.normalization import (
    GenericFields,
    NormalizationService,
    SemanticFields,
    SimpleFields,
)
from ingestion.schemas import FieldProvenance, ProducingStage, SourceDocument
from ingestion.services import RunSourceImport
from llm.provider import LLMResponse, LLMUsage
from opportunities.models import ActionKind, Opportunity, OpportunityKind, ParticipationMode

pytestmark = pytest.mark.django_db


class FakeProvider:
    key = "fake"

    def __init__(self, outputs):
        self.outputs = list(outputs)
        self.calls = []

    def generate_structured(self, **kwargs):
        self.calls.append(kwargs)
        output = self.outputs.pop(0)
        return LLMResponse(
            output=output,
            provider_key=self.key,
            model=f"{kwargs['model']}-returned",
            response_id=f"response-{len(self.calls)}",
            usage=LLMUsage(input_tokens=20, output_tokens=10),
        )


def evidence(field, stage):
    return FieldProvenance(
        field=field,
        origin="EXPLICIT",
        confidence=0.99,
        source_path=None,
        evidence_quote="Civic workshop",
        stage=stage,
    )


def source_document(**updates):
    values = {
        "external_id": "record-en",
        "source_entity_id": "record",
        "source_language": "en",
        "source_url": "https://source.test/items/record",
        "source_updated_at": datetime(2026, 8, 1, tzinfo=UTC),
        "raw_payload": {"id": "record"},
        "readable_text": "Civic workshop. Young people aged 18 to 25 may attend.",
        "structured_values": {
            "source_fields": {"title": "Civic workshop"},
            "locked": {
                "starts_at": None,
                "starts_at_precision": "UNKNOWN",
                "ends_at": None,
                "application_deadline_at": None,
                "application_deadline_at_precision": "UNKNOWN",
                "temporal_timezone": "UTC",
                "participation_mode": "UNSPECIFIED",
                "country_code": None,
                "action_kind": "LEARN_MORE",
                "action_url": "https://source.test/items/record",
                "image_url": None,
            },
        },
        "allowed_urls": ["https://source.test/items/record"],
        "parser_key": "eu_youth_events.v1",
        "parser_version": "eyp-reader-v3.1",
        "policy_version": "eyp-v3.1",
    }
    values.update(updates)
    return SourceDocument.model_validate(values)


def simple_output():
    return SimpleFields(
        title="Civic Workshop",
        organizer_name=None,
        venue_name=None,
        city=None,
        address=None,
        provenance=[evidence("title", ProducingStage.SIMPLE)],
    )


def semantic_output(*, kind=OpportunityKind.EVENT, funding_type=None):
    populated = [
        "description",
        "kind",
        "formats",
        "audience_tags",
        "age_groups",
        "minimum_age",
        "maximum_age",
        "eligibility_summary",
    ]
    if funding_type:
        populated.append("funding_type")
    return SemanticFields(
        description="<p>A civic workshop for young people.</p>",
        kind=kind,
        formats=["WORKSHOP"],
        funding_type=funding_type,
        audience_tags=["YOUNG_PEOPLE"],
        age_groups=["YOUNG_ADULTS_18_30"],
        minimum_age=18,
        maximum_age=25,
        eligibility_summary="Young people aged 18 to 25 may attend.",
        participation_mode=None,
        country_code=None,
        provenance=[evidence(field, ProducingStage.SEMANTIC) for field in populated],
    )


def source_record(source, document):
    return SourceRecord.objects.create(
        source=source,
        external_id=document.external_id,
        source_entity_id=document.source_entity_id,
        source_language=document.source_language,
        source_url=str(document.source_url),
        source_updated_at=document.source_updated_at,
        parser_key=document.parser_key,
        parser_version=document.parser_version,
        policy_version=document.policy_version,
        document_hash=document.document_hash,
        raw_payload=document.raw_payload,
        readable_text=document.readable_text,
        structured_values=document.structured_values,
        allowed_urls=[str(url) for url in document.allowed_urls],
        last_seen_at=datetime.now(UTC),
    )


def test_source_specific_routes_models_and_preserves_locked_facts(settings, source):
    document = source_document()
    provider = FakeProvider([simple_output(), semantic_output()])
    record = source_record(source, document)
    settings.NORMALIZATION_SIMPLE_MODEL = "nano-test"
    settings.NORMALIZATION_SEMANTIC_MODEL = "terra-test"

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    assert [call["model"] for call in provider.calls] == ["nano-test", "terra-test"]
    assert provider.calls[0]["reasoning_effort"] == "none"
    assert provider.calls[1]["reasoning_effort"] == "medium"
    assert outcome.envelope.candidate.action_url == document.source_url
    assert outcome.envelope.candidate.language == "en"
    assert outcome.envelope.candidate.minimum_age == 18
    attempts = list(NormalizationAttempt.objects.filter(source_record=record))
    assert len(attempts) == 2
    assert all(attempt.status == "SUCCEEDED" for attempt in attempts)


def test_semantic_validation_failure_is_returned_for_corrective_retry(settings, source):
    document = source_document()
    provider = FakeProvider(
        [
            simple_output(),
            semantic_output(kind=OpportunityKind.EVENT, funding_type="GRANT"),
            semantic_output(kind=OpportunityKind.FUNDING, funding_type="GRANT"),
        ]
    )
    record = source_record(source, document)
    settings.NORMALIZATION_MAX_CORRECTIVE_ATTEMPTS = 2

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    assert outcome.attempts == 3
    assert "incompatible_funding_type" in provider.calls[2]["user_prompt"]
    assert "Set funding_type to null unless kind is FUNDING" in provider.calls[2]["user_prompt"]
    assert list(
        NormalizationAttempt.objects.filter(source_record=record)
        .values_list("status", flat=True)
        .order_by("created_at", "pk")
    ) == ["SUCCEEDED", "INVALID", "SUCCEEDED"]


def test_description_summary_section_is_rejected_and_repaired(settings, source):
    document = source_document()
    invalid = semantic_output().model_copy(
        update={
            "description": (
                "<h2>Executive Summary</h2><p>A civic workshop for young people.</p>"
            )
        }
    )
    provider = FakeProvider([simple_output(), invalid, semantic_output()])
    record = source_record(source, document)

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    invalid_attempt = NormalizationAttempt.objects.get(
        source_record=record,
        stage="SEMANTIC",
        status="INVALID",
    )
    assert invalid_attempt.validation_errors[0]["code"] == "summary_section_forbidden"
    assert "summary_section_forbidden" in provider.calls[-1]["user_prompt"]
    assert outcome.attempts == 3
    assert list(
        NormalizationAttempt.objects.filter(source_record=record).values_list("status", flat=True)
        .order_by("created_at", "pk")
    ) == ["SUCCEEDED", "INVALID", "SUCCEEDED"]


def test_locked_field_change_and_unsafe_html_are_repaired(settings, source):
    document = source_document()
    changed_locked = semantic_output().model_copy(
        update={
            "participation_mode": ParticipationMode.ONLINE,
            "provenance": [
                *semantic_output().provenance,
                evidence("participation_mode", ProducingStage.SEMANTIC),
            ],
        }
    )
    unsafe = semantic_output().model_copy(
        update={"description": "<script>alert(1)</script><p>Civic workshop</p>"}
    )
    provider = FakeProvider([simple_output(), changed_locked, unsafe, semantic_output()])
    record = source_record(source, document)
    settings.NORMALIZATION_MAX_CORRECTIVE_ATTEMPTS = 2

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    assert "locked_field_modified" in provider.calls[2]["user_prompt"]
    assert "unsafe_html" in provider.calls[3]["user_prompt"]


def test_missing_evidence_exhausts_all_three_attempts(settings, source):
    document = source_document()
    incomplete = semantic_output().model_copy(
        update={
            "provenance": [
                item for item in semantic_output().provenance if item.field != "kind"
            ]
        }
    )
    provider = FakeProvider([simple_output(), incomplete, incomplete, incomplete])
    record = source_record(source, document)
    settings.NORMALIZATION_MAX_CORRECTIVE_ATTEMPTS = 2

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert not outcome.accepted
    assert outcome.attempts == 4
    assert outcome.errors[0].code == "missing_evidence"
    assert NormalizationAttempt.objects.filter(
        source_record=record,
        status="INVALID",
    ).count() == 3


def generic_output(action_url):
    values = {
        "description": "<p>A civic workshop.</p>",
        "kind": "EVENT",
        "formats": ["WORKSHOP"],
        "funding_type": None,
        "audience_tags": ["YOUNG_PEOPLE"],
        "age_groups": ["UNSPECIFIED"],
        "minimum_age": None,
        "maximum_age": None,
        "eligibility_summary": "",
        "participation_mode": "UNSPECIFIED",
        "country_code": None,
        "title": "Civic Workshop",
        "organizer_name": None,
        "starts_at": None,
        "starts_at_precision": "UNKNOWN",
        "ends_at": None,
        "application_deadline_at": None,
        "application_deadline_at_precision": "UNKNOWN",
        "temporal_timezone": "UTC",
        "venue_name": None,
        "city": None,
        "address": None,
        "action_kind": "LEARN_MORE",
        "action_url": action_url,
        "image_url": None,
    }
    populated = [field for field, value in values.items() if value not in (None, "", [])]
    values["provenance"] = [evidence(field, ProducingStage.GENERIC) for field in populated]
    return GenericFields.model_validate(values)


def test_generic_retries_an_invented_url(settings, source):
    document = source_document(
        parser_key="generic.v1",
        parser_version="generic-reader-v1",
        policy_version="generic-policy-v1",
        normalization_mode="generic",
    )
    provider = FakeProvider(
        [
            generic_output("https://invented.test/apply"),
            generic_output("https://source.test/items/record"),
        ]
    )
    record = source_record(source, document)
    settings.NORMALIZATION_MAX_CORRECTIVE_ATTEMPTS = 2

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    assert outcome.envelope.candidate.action_url == document.source_url
    assert "url_not_discovered" in provider.calls[1]["user_prompt"]


def test_repair_prompt_requires_verbatim_original_language_evidence(settings, source):
    document = source_document()
    bad_evidence = semantic_output().model_copy(
        update={
            "provenance": [
                item.model_copy(update={"evidence_quote": "Translated paraphrase"})
                for item in semantic_output().provenance
            ]
        }
    )
    provider = FakeProvider([simple_output(), bad_evidence, semantic_output()])
    record = source_record(source, document)

    outcome = NormalizationService(provider).normalize(document, source_record=record)

    assert outcome.accepted
    repair_prompt = provider.calls[2]["user_prompt"]
    assert "evidence_quote_not_found" in repair_prompt
    assert "exact contiguous" in repair_prompt
    assert "original-language document" in repair_prompt


def test_reprocess_rejected_translation_group_publishes_canonical(
    monkeypatch, source
):
    english = source_document()
    polish = source_document(
        external_id="record-pl",
        source_language="pl",
        readable_text="Warsztat obywatelski dla młodych osób.",
        raw_payload={"id": "record", "language": "pl"},
    )
    english_record = source_record(source, english)
    polish_record = source_record(source, polish)
    SourceRecord.objects.filter(pk__in=[english_record.pk, polish_record.pk]).update(
        normalization_status=NormalizationStatus.REJECTED
    )
    provider = FakeProvider([simple_output(), semantic_output()])
    monkeypatch.setattr(
        reprocess_command,
        "NormalizationService",
        lambda bypass_cache=False: NormalizationService(
            provider, bypass_cache=bypass_cache
        ),
    )

    call_command("reprocess_source_records", source=source.adapter_key)

    assert len(provider.calls) == 2
    assert Opportunity.objects.count() == 1
    opportunity = Opportunity.objects.get()
    assert opportunity.external_id == "entity:record"
    assert opportunity.source_records.count() == 2
    assert not SourceRecord.objects.filter(
        normalization_status=NormalizationStatus.REJECTED
    ).exists()


def test_unavailable_provider_rejects_without_placeholder(source):
    document = source_document()
    record = source_record(source, document)

    outcome = NormalizationService(False).normalize(document, source_record=record)

    assert not outcome.accepted
    assert outcome.errors[0].code == "provider_unavailable"
    assert NormalizationAttempt.objects.get(source_record=record).status == "FAILED"


def test_oversized_generic_document_is_rejected_before_model_call():
    with pytest.raises(ValidationError, match="100000"):
        source_document(
            readable_text="x" * 100_001,
            normalization_mode="generic",
            parser_key="generic.v1",
            parser_version="generic-reader-v1",
            policy_version="generic-policy-v1",
        )


def test_cache_key_changes_with_model(settings, source):
    document = source_document()
    provider = FakeProvider([simple_output(), semantic_output()])
    record = source_record(source, document)
    settings.NORMALIZATION_SIMPLE_MODEL = "nano-a"
    settings.NORMALIZATION_SEMANTIC_MODEL = "terra-a"
    assert NormalizationService(provider).normalize(document, source_record=record).accepted

    cached_provider = FakeProvider([])
    cached = NormalizationService(cached_provider).normalize(document, source_record=record)
    assert cached.accepted and cached.cached == 2
    assert cached_provider.calls == []

    settings.NORMALIZATION_SIMPLE_MODEL = "nano-b"
    changed_provider = FakeProvider([simple_output(), semantic_output()])
    changed = NormalizationService(changed_provider).normalize(document, source_record=record)
    assert changed.accepted
    assert [call["model"] for call in changed_provider.calls] == ["nano-b"]


class DocumentAdapter:
    def __init__(self, source, documents):
        self.source = source
        self.documents = documents

    def fetch_records(self):
        return len(self.documents), self.documents

    @staticmethod
    def external_id(document):
        return document.external_id

    @staticmethod
    def to_document(document):
        return document


@pytest.mark.django_db(transaction=True)
def test_source_record_is_committed_before_external_normalization(source):
    class VisibilityCheckingProvider(FakeProvider):
        record_was_visible = False

        def generate_structured(self, **kwargs):
            observer = connection.copy()
            try:
                with observer.cursor() as cursor:
                    cursor.execute(
                        "SELECT COUNT(*) FROM ingestion_sourcerecord "
                        "WHERE external_id = %s",
                        ["record-en"],
                    )
                    self.record_was_visible = cursor.fetchone()[0] == 1
            finally:
                observer.close()
            return super().generate_structured(**kwargs)

    provider = VisibilityCheckingProvider([simple_output(), semantic_output()])

    RunSourceImport(
        source,
        adapter=DocumentAdapter(source, [source_document()]),
        normalizer=NormalizationService(provider),
        geocoder=False,
        duplicate_checker=False,
        deduplication_embedder=False,
    ).execute()

    assert provider.record_was_visible


@pytest.mark.django_db(transaction=True)
def test_multiple_entities_normalize_concurrently(settings, source):
    settings.NORMALIZATION_MAX_WORKERS = 2

    class ConcurrentProvider:
        key = "fake"

        def __init__(self):
            self.simple_barrier = Barrier(2)
            self.lock = Lock()
            self.calls = 0

        def generate_structured(self, **kwargs):
            if kwargs["output_model"] is SimpleFields:
                self.simple_barrier.wait(timeout=5)
                output = simple_output()
            else:
                output = semantic_output()
            with self.lock:
                self.calls += 1
                response_id = f"response-{self.calls}"
            return LLMResponse(
                output=output,
                provider_key=self.key,
                model=kwargs["model"],
                response_id=response_id,
                usage=LLMUsage(input_tokens=20, output_tokens=10),
            )

    documents = [
        source_document(),
        source_document(
            external_id="record-2-en",
            source_entity_id="record-2",
            raw_payload={"id": "record-2"},
        ),
    ]
    provider = ConcurrentProvider()

    outcome = RunSourceImport(
        source,
        adapter=DocumentAdapter(source, documents),
        normalizer=NormalizationService(provider),
        geocoder=False,
        duplicate_checker=False,
        deduplication_embedder=False,
    ).execute()

    assert outcome.run.normalizations_succeeded == 2
    assert Opportunity.objects.count() == 2
    assert provider.calls == 4


def test_multilingual_entity_publishes_once_and_rejection_keeps_last_good(settings, source):
    english = source_document()
    polish = source_document(
        external_id="record-pl",
        source_language="pl",
        readable_text="Warsztat obywatelski dla młodych osób.",
        raw_payload={"id": "record", "language": "pl"},
    )
    provider = FakeProvider([simple_output(), semantic_output()])
    runner = RunSourceImport(
        source,
        adapter=DocumentAdapter(source, [polish, english]),
        normalizer=NormalizationService(provider),
        geocoder=False,
        duplicate_checker=False,
        deduplication_embedder=False,
    )

    first = runner.execute()

    assert first.run.status == ImportRunStatus.SUCCEEDED
    assert source.opportunities.count() == 1
    opportunity = source.opportunities.get()
    assert opportunity.external_id == "entity:record"
    assert opportunity.language == "en"
    assert opportunity.kind == OpportunityKind.EVENT
    assert opportunity.source_records.count() == 2
    assert opportunity.source_records.filter(is_primary=True).count() == 1

    revised = source_document(readable_text=english.readable_text + " Updated.")
    bad = semantic_output(kind=OpportunityKind.EVENT, funding_type="GRANT")
    failed_provider = FakeProvider([simple_output(), bad, bad, bad])
    runner.adapter = DocumentAdapter(source, [revised, polish])
    runner.normalizer = NormalizationService(failed_provider)

    second = runner.execute()

    opportunity.refresh_from_db()
    assert second.run.status == ImportRunStatus.SUCCEEDED
    assert second.run.records_rejected == 1
    assert opportunity.title == "Civic Workshop"
    assert opportunity.status == "PUBLISHED"


def test_cross_source_match_consolidates_to_one_stable_opportunity(opportunity):
    second_source = Source.objects.create(
        name="Second source",
        adapter_key="second.v1",
        configuration={},
        sync_interval=timedelta(hours=6),
        attribution_name="Second",
        attribution_text="Second",
        attribution_url="https://second.test",
    )
    shadow = Opportunity.objects.create(
        source=second_source,
        external_id="entity:shared",
        kind=OpportunityKind.EVENT,
        title="Civic Workshop",
        description="<p>A civic workshop.</p>",
        language="en",
        audience_tags=["YOUNG_PEOPLE"],
        age_groups=["UNSPECIFIED"],
        participation_mode=ParticipationMode.UNSPECIFIED,
        action_kind=ActionKind.LEARN_MORE,
        action_url="https://source.test/items/record",
        source_url="https://source.test/items/record",
        last_seen_at=datetime.now(UTC),
        raw_payload={"id": "record"},
        duplicate_of=opportunity,
    )
    document = source_document(
        parser_key="generic.v1",
        parser_version="generic-reader-v1",
        policy_version="generic-policy-v1",
        normalization_mode="generic",
    )
    normalized = {
        **generic_output("https://source.test/items/record").model_dump(
            mode="json", exclude={"provenance"}
        ),
        "external_id": "entity:shared",
        "source_entity_id": "shared",
        "language": "en",
        "source_url": str(document.source_url),
        "source_updated_at": None,
        "raw_payload": document.raw_payload,
    }
    record = SourceRecord.objects.create(
        source=second_source,
        opportunity=shadow,
        external_id="record-en",
        source_entity_id="shared",
        source_language="en",
        source_url=str(document.source_url),
        parser_key=document.parser_key,
        parser_version=document.parser_version,
        policy_version=document.policy_version,
        document_hash=document.document_hash,
        raw_payload=document.raw_payload,
        readable_text=document.readable_text,
        structured_values=document.structured_values,
        allowed_urls=[str(url) for url in document.allowed_urls],
        normalization_status="SUCCEEDED",
        normalized_data=normalized,
        field_provenance={},
        last_seen_at=datetime.now(UTC),
    )
    backup_data = {**normalized, "title": "Backup source title"}
    SourceRecord.objects.create(
        source=opportunity.source,
        opportunity=opportunity,
        external_id="backup-en",
        source_entity_id="shared",
        source_language="en",
        source_url=str(document.source_url),
        parser_key=document.parser_key,
        parser_version=document.parser_version,
        policy_version=document.policy_version,
        document_hash=document.document_hash,
        raw_payload=document.raw_payload,
        readable_text=document.readable_text,
        structured_values=document.structured_values,
        allowed_urls=[str(url) for url in document.allowed_urls],
        normalization_status="SUCCEEDED",
        normalized_data=backup_data,
        field_provenance={},
        last_seen_at=datetime.now(UTC),
    )
    runner = RunSourceImport(
        second_source,
        adapter=DocumentAdapter(second_source, []),
        normalizer=False,
        geocoder=False,
        duplicate_checker=False,
        deduplication_embedder=False,
    )

    runner._link_source_records({"entity:shared": [record]})

    record.refresh_from_db()
    assert record.opportunity_id == opportunity.pk
    assert not Opportunity.objects.filter(pk=shadow.pk).exists()
    assert Opportunity.objects.count() == 1

    for _attempt in range(3):
        runner.execute()

    record.refresh_from_db()
    opportunity.refresh_from_db()
    assert record.status == "WITHDRAWN"
    assert opportunity.status == "PUBLISHED"
    assert opportunity.title == "Backup source title"
    assert opportunity.pk == record.opportunity_id
