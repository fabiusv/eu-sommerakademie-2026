import django.contrib.postgres.fields
from django.db import migrations, models


def require_fresh_database(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    User = apps.get_model("accounts", "User")
    if Opportunity.objects.exists() or User.objects.exists():
        raise RuntimeError(
            "V3 normalization requires a fresh database; V2 opportunities and accounts are not migrated"
        )


class Migration(migrations.Migration):
    dependencies = [
        ("accounts", "0001_initial"),
        ("opportunities", "0006_duplicatedecision_opportunity_action_url_hash_and_more"),
    ]

    operations = [
        migrations.RunPython(require_fresh_database, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="opportunity",
            name="kind",
            field=models.CharField(
                choices=[
                    ("EVENT", "Event"),
                    ("PROGRAMME", "Programme"),
                    ("FUNDING", "Funding"),
                    ("VOLUNTEERING", "Volunteering"),
                    ("RECRUITMENT", "Recruitment"),
                    ("EXCHANGE", "Exchange"),
                    ("COMPETITION", "Competition"),
                    ("OTHER", "Other"),
                ],
                max_length=24,
            ),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="formats",
            field=django.contrib.postgres.fields.ArrayField(
                base_field=models.CharField(
                    choices=[
                        ("DIALOGUE", "Dialogue"),
                        ("DEBATE", "Debate"),
                        ("TALK", "Talk"),
                        ("WORKSHOP", "Workshop"),
                        ("TRAINING", "Training"),
                        ("MEETUP", "Meetup"),
                        ("CONFERENCE", "Conference"),
                        ("INFO_SESSION", "Information session"),
                        ("CULTURAL_EVENT", "Cultural event"),
                        ("CEREMONY", "Ceremony"),
                    ],
                    max_length=24,
                ),
                blank=True,
                default=list,
                size=None,
            ),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="funding_type",
            field=models.CharField(
                blank=True,
                choices=[("SCHOLARSHIP", "Scholarship"), ("GRANT", "Grant")],
                max_length=16,
                null=True,
            ),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="audience_tags",
            field=django.contrib.postgres.fields.ArrayField(
                base_field=models.CharField(
                    choices=[
                        ("GENERAL_PUBLIC", "General public"),
                        ("YOUNG_PEOPLE", "Young people"),
                        ("YOUTH_WORKERS", "Youth workers"),
                        ("STUDENTS", "Students"),
                        ("EDUCATORS", "Educators"),
                        ("RESEARCHERS", "Researchers"),
                        ("ENTREPRENEURS", "Entrepreneurs"),
                        ("JOURNALISTS", "Journalists"),
                        ("CIVIL_SOCIETY", "Civil society"),
                        ("PUBLIC_AUTHORITIES", "Public authorities"),
                        ("ORGANISATIONS", "Organisations"),
                        ("OTHER", "Other"),
                    ],
                    max_length=32,
                ),
                blank=True,
                default=list,
                size=None,
            ),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="minimum_age",
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="maximum_age",
            field=models.PositiveSmallIntegerField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="eligibility_summary",
            field=models.TextField(blank=True),
        ),
        migrations.AddField(
            model_name="opportunity",
            name="venue_name",
            field=models.CharField(blank=True, max_length=255, null=True),
        ),
        migrations.AddConstraint(
            model_name="opportunity",
            constraint=models.CheckConstraint(
                condition=models.Q(funding_type__isnull=True) | models.Q(kind="FUNDING"),
                name="opportunity_funding_type_requires_funding",
            ),
        ),
        migrations.AddConstraint(
            model_name="opportunity",
            constraint=models.CheckConstraint(
                condition=models.Q(minimum_age__isnull=True)
                | models.Q(maximum_age__isnull=True)
                | models.Q(maximum_age__gte=models.F("minimum_age")),
                name="opportunity_age_range_valid",
            ),
        ),
    ]
