from django.db import migrations

AGE_GROUP_RANGES = (
    ("CHILDREN_0_12", 0, 12),
    ("TEENAGERS_13_17", 13, 17),
    ("YOUNG_ADULTS_18_30", 18, 30),
    ("ADULTS_31_64", 31, 64),
    ("OLDER_ADULTS_65_PLUS", 65, 120),
)


def age_groups(values):
    minimum = values.get("minimum_age")
    maximum = values.get("maximum_age")
    if minimum is None and maximum is None:
        return ["UNSPECIFIED"]
    lower = minimum if minimum is not None else 0
    upper = maximum if maximum is not None else 120
    if lower == 0 and upper == 120:
        return ["ALL_AGES"]
    return [
        group
        for group, group_lower, group_upper in AGE_GROUP_RANGES
        if lower <= group_upper and upper >= group_lower
    ]


def update_normalized_records(apps, schema_editor):
    SourceRecord = apps.get_model("ingestion", "SourceRecord")
    for record in SourceRecord.objects.exclude(normalized_data={}):
        normalized = dict(record.normalized_data)
        normalized.pop("summary", None)
        normalized["age_groups"] = age_groups(normalized)
        if not normalized.get("audience_tags"):
            normalized["audience_tags"] = ["UNSPECIFIED"]

        provenance = dict(record.field_provenance)
        provenance.pop("summary", None)
        age_evidence = provenance.get("minimum_age") or provenance.get("maximum_age")
        if age_evidence:
            provenance["age_groups"] = {**age_evidence, "field": "age_groups"}

        record.normalized_data = normalized
        record.field_provenance = provenance
        record.save(update_fields=("normalized_data", "field_provenance", "updated_at"))


class Migration(migrations.Migration):
    dependencies = [
        ("ingestion", "0007_v3_source_records"),
        ("opportunities", "0008_remove_summary_add_age_groups"),
    ]

    operations = [
        migrations.RunPython(update_normalized_records, migrations.RunPython.noop),
    ]
