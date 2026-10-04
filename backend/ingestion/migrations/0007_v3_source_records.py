import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("ingestion", "0006_importrun_duplicates_linked_and_more"),
        ("opportunities", "0007_v3_canonical_taxonomy"),
    ]

    operations = [
        migrations.AddField(
            model_name="importrun",
            name="normalizations_succeeded",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="importrun",
            name="normalizations_cached",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="importrun",
            name="normalizations_failed",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="importrun",
            name="normalization_attempts",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.CreateModel(
            name="SourceRecord",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("external_id", models.CharField(max_length=255)),
                ("source_entity_id", models.CharField(blank=True, max_length=255, null=True)),
                ("source_language", models.CharField(max_length=16)),
                ("source_url", models.URLField(max_length=1000)),
                ("source_updated_at", models.DateTimeField(blank=True, null=True)),
                ("parser_key", models.CharField(max_length=100)),
                ("parser_version", models.CharField(max_length=100)),
                ("policy_version", models.CharField(max_length=100)),
                ("document_hash", models.CharField(db_index=True, max_length=64)),
                ("raw_payload", models.JSONField()),
                ("readable_text", models.TextField()),
                ("structured_values", models.JSONField(default=dict)),
                ("allowed_urls", models.JSONField(default=list)),
                ("normalization_status", models.CharField(choices=[("PENDING", "Pending"), ("SUCCEEDED", "Succeeded"), ("REJECTED", "Rejected")], default="PENDING", max_length=16)),
                ("normalized_data", models.JSONField(blank=True, default=dict)),
                ("field_provenance", models.JSONField(blank=True, default=dict)),
                ("status", models.CharField(choices=[("PUBLISHED", "Published"), ("WITHDRAWN", "Withdrawn")], default="PUBLISHED", max_length=16)),
                ("is_primary", models.BooleanField(default=False)),
                ("last_seen_at", models.DateTimeField()),
                ("consecutive_missing_syncs", models.PositiveSmallIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("opportunity", models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="source_records", to="opportunities.opportunity")),
                ("source", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT, related_name="source_records", to="ingestion.source")),
            ],
            options={
                "indexes": [
                    models.Index(fields=["source", "source_entity_id"], name="ingestion_s_source__e810e6_idx"),
                    models.Index(fields=["source", "status", "last_seen_at"], name="ingestion_s_source__0ec7b6_idx"),
                    models.Index(fields=["normalization_status", "updated_at"], name="ingestion_s_normali_88ffa9_idx"),
                ],
                "constraints": [
                    models.UniqueConstraint(fields=("source", "external_id"), name="unique_source_record_external_id"),
                    models.UniqueConstraint(condition=models.Q(("is_primary", True)), fields=("opportunity",), name="unique_primary_source_record"),
                ],
            },
        ),
        migrations.CreateModel(
            name="NormalizationAttempt",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("stage", models.CharField(choices=[("SIMPLE", "Simple text"), ("SEMANTIC", "Semantic"), ("GENERIC", "Generic")], max_length=16)),
                ("attempt_number", models.PositiveSmallIntegerField()),
                ("input_hash", models.CharField(db_index=True, max_length=64)),
                ("policy_version", models.CharField(max_length=100)),
                ("prompt_version", models.CharField(max_length=100)),
                ("provider_key", models.CharField(max_length=64)),
                ("configured_model", models.CharField(max_length=100)),
                ("returned_model", models.CharField(blank=True, max_length=100)),
                ("provider_response_id", models.CharField(blank=True, max_length=255)),
                ("status", models.CharField(choices=[("SUCCEEDED", "Succeeded"), ("INVALID", "Invalid"), ("FAILED", "Provider failure")], max_length=16)),
                ("output", models.JSONField(blank=True, default=dict)),
                ("validation_errors", models.JSONField(blank=True, default=list)),
                ("input_tokens", models.PositiveIntegerField(default=0)),
                ("output_tokens", models.PositiveIntegerField(default=0)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("source_record", models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name="normalization_attempts", to="ingestion.sourcerecord")),
            ],
            options={
                "ordering": ("source_record", "stage", "attempt_number"),
            },
        ),
    ]
