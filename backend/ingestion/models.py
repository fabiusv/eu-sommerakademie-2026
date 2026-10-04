from datetime import timedelta

from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from pgvector.django import VectorField


class Source(models.Model):
    name = models.CharField(max_length=255)
    adapter_key = models.CharField(max_length=100, unique=True)
    configuration = models.JSONField(default=dict, blank=True)
    sync_interval = models.DurationField()
    enabled = models.BooleanField(default=True)
    attribution_name = models.CharField(max_length=255)
    attribution_text = models.TextField()
    attribution_url = models.URLField(max_length=1000)
    last_success_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.CheckConstraint(
                condition=Q(sync_interval__gt=timedelta(0)),
                name="source_sync_interval_positive",
            )
        ]

    def __str__(self) -> str:
        return self.name

    def clean(self):
        super().clean()
        from ingestion.adapters import get_adapter

        try:
            adapter_class = get_adapter(self.adapter_key)
            adapter_class.validate_configuration(self.configuration)
        except ValueError as exc:
            field = "adapter_key" if "Unknown source adapter" in str(exc) else "configuration"
            raise ValidationError({field: str(exc)}) from exc


class SourceRecordStatus(models.TextChoices):
    PUBLISHED = "PUBLISHED", "Published"
    WITHDRAWN = "WITHDRAWN", "Withdrawn"


class NormalizationStatus(models.TextChoices):
    PENDING = "PENDING", "Pending"
    SUCCEEDED = "SUCCEEDED", "Succeeded"
    REJECTED = "REJECTED", "Rejected"


class SourceRecord(models.Model):
    """Source-owned input and normalization state for one localized record."""

    source = models.ForeignKey(Source, on_delete=models.PROTECT, related_name="source_records")
    opportunity = models.ForeignKey(
        "opportunities.Opportunity",
        on_delete=models.SET_NULL,
        related_name="source_records",
        null=True,
        blank=True,
    )
    external_id = models.CharField(max_length=255)
    source_entity_id = models.CharField(max_length=255, null=True, blank=True)
    source_language = models.CharField(max_length=16)
    source_url = models.URLField(max_length=1000)
    source_updated_at = models.DateTimeField(null=True, blank=True)
    parser_key = models.CharField(max_length=100)
    parser_version = models.CharField(max_length=100)
    policy_version = models.CharField(max_length=100)
    document_hash = models.CharField(max_length=64, db_index=True)
    raw_payload = models.JSONField()
    readable_text = models.TextField()
    structured_values = models.JSONField(default=dict)
    allowed_urls = models.JSONField(default=list)
    normalization_status = models.CharField(
        max_length=16,
        choices=NormalizationStatus.choices,
        default=NormalizationStatus.PENDING,
    )
    normalized_data = models.JSONField(default=dict, blank=True)
    field_provenance = models.JSONField(default=dict, blank=True)
    status = models.CharField(
        max_length=16,
        choices=SourceRecordStatus.choices,
        default=SourceRecordStatus.PUBLISHED,
    )
    is_primary = models.BooleanField(default=False)
    last_seen_at = models.DateTimeField()
    consecutive_missing_syncs = models.PositiveSmallIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("source", "external_id"),
                name="unique_source_record_external_id",
            ),
            models.UniqueConstraint(
                fields=("opportunity",),
                condition=Q(is_primary=True),
                name="unique_primary_source_record",
            ),
        ]
        indexes = [
            models.Index(fields=("source", "source_entity_id")),
            models.Index(fields=("source", "status", "last_seen_at")),
            models.Index(fields=("normalization_status", "updated_at")),
        ]

    def __str__(self) -> str:
        return f"{self.source.adapter_key}:{self.external_id}"


class NormalizationStage(models.TextChoices):
    SIMPLE = "SIMPLE", "Simple text"
    SEMANTIC = "SEMANTIC", "Semantic"
    GENERIC = "GENERIC", "Generic"


class NormalizationAttemptStatus(models.TextChoices):
    SUCCEEDED = "SUCCEEDED", "Succeeded"
    INVALID = "INVALID", "Invalid"
    FAILED = "FAILED", "Provider failure"


class NormalizationAttempt(models.Model):
    source_record = models.ForeignKey(
        SourceRecord,
        on_delete=models.CASCADE,
        related_name="normalization_attempts",
    )
    stage = models.CharField(max_length=16, choices=NormalizationStage.choices)
    attempt_number = models.PositiveSmallIntegerField()
    input_hash = models.CharField(max_length=64, db_index=True)
    policy_version = models.CharField(max_length=100)
    prompt_version = models.CharField(max_length=100)
    provider_key = models.CharField(max_length=64)
    configured_model = models.CharField(max_length=100)
    returned_model = models.CharField(max_length=100, blank=True)
    provider_response_id = models.CharField(max_length=255, blank=True)
    status = models.CharField(max_length=16, choices=NormalizationAttemptStatus.choices)
    output = models.JSONField(default=dict, blank=True)
    validation_errors = models.JSONField(default=list, blank=True)
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ("source_record", "stage", "attempt_number")


class ClassificationResult(models.Model):
    classifier_key = models.CharField(max_length=100)
    classifier_version = models.CharField(max_length=100)
    input_hash = models.CharField(max_length=64)
    provider_key = models.CharField(max_length=64)
    model_key = models.CharField(max_length=100)
    provider_response_id = models.CharField(max_length=255, blank=True)
    output = models.JSONField()
    input_tokens = models.PositiveIntegerField(default=0)
    output_tokens = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=("classifier_key", "classifier_version", "input_hash"),
                name="unique_classifier_version_input",
            )
        ]
        indexes = [
            models.Index(
                fields=("classifier_key", "classifier_version", "input_hash"),
                name="classification_cache_idx",
            )
        ]

    def __str__(self) -> str:
        return f"{self.classifier_key}@{self.classifier_version}:{self.input_hash[:12]}"


class EmbeddingResult(models.Model):
    """Versioned, content-addressed embedding shared by matching records."""

    embedder_key = models.CharField(max_length=100)
    embedder_version = models.CharField(max_length=100)
    input_hash = models.CharField(max_length=64)
    provider_key = models.CharField(max_length=64)
    model_key = models.CharField(max_length=100)
    provider_response_id = models.CharField(max_length=255, blank=True)
    dimensions = models.PositiveIntegerField()
    embedding = VectorField()
    input_tokens = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=(
                    "embedder_key",
                    "embedder_version",
                    "provider_key",
                    "model_key",
                    "input_hash",
                ),
                name="unique_embedding_version_input",
            )
        ]
        indexes = [
            models.Index(
                fields=(
                    "embedder_key",
                    "embedder_version",
                    "provider_key",
                    "model_key",
                    "input_hash",
                ),
                name="embedding_cache_idx",
            )
        ]

    def __str__(self) -> str:
        return f"{self.embedder_key}@{self.embedder_version}:{self.input_hash[:12]}"


class ImportRunStatus(models.TextChoices):
    RUNNING = "RUNNING", "Running"
    SUCCEEDED = "SUCCEEDED", "Succeeded"
    FAILED = "FAILED", "Failed"
    SKIPPED = "SKIPPED", "Skipped"


class ImportRun(models.Model):
    source = models.ForeignKey(Source, on_delete=models.PROTECT, related_name="import_runs")
    status = models.CharField(
        max_length=16, choices=ImportRunStatus.choices, default=ImportRunStatus.RUNNING
    )
    started_at = models.DateTimeField()
    finished_at = models.DateTimeField(null=True, blank=True)
    records_received = models.PositiveIntegerField(default=0)
    opportunities_created = models.PositiveIntegerField(default=0)
    opportunities_updated = models.PositiveIntegerField(default=0)
    records_unchanged = models.PositiveIntegerField(default=0)
    records_ignored = models.PositiveIntegerField(default=0)
    records_rejected = models.PositiveIntegerField(default=0)
    records_missing = models.PositiveIntegerField(default=0)
    classifications_succeeded = models.PositiveIntegerField(default=0)
    classifications_cached = models.PositiveIntegerField(default=0)
    classifications_failed = models.PositiveIntegerField(default=0)
    normalizations_succeeded = models.PositiveIntegerField(default=0)
    normalizations_cached = models.PositiveIntegerField(default=0)
    normalizations_failed = models.PositiveIntegerField(default=0)
    normalization_attempts = models.PositiveIntegerField(default=0)
    embeddings_succeeded = models.PositiveIntegerField(default=0)
    embeddings_cached = models.PositiveIntegerField(default=0)
    embeddings_failed = models.PositiveIntegerField(default=0)
    duplicates_linked = models.PositiveIntegerField(default=0)
    duplicates_uncertain = models.PositiveIntegerField(default=0)
    geocoding_succeeded = models.PositiveIntegerField(default=0)
    geocoding_no_match = models.PositiveIntegerField(default=0)
    geocoding_failed = models.PositiveIntegerField(default=0)
    error_summary = models.TextField(blank=True)

    class Meta:
        ordering = ("-started_at",)

    def __str__(self) -> str:
        return f"{self.source.name}: {self.status} at {self.started_at.isoformat()}"
