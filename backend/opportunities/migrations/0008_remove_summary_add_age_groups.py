import django.contrib.postgres.fields
from django.db import migrations, models

AGE_GROUP_RANGES = (
    ("CHILDREN_0_12", 0, 12),
    ("TEENAGERS_13_17", 13, 17),
    ("YOUNG_ADULTS_18_30", 18, 30),
    ("ADULTS_31_64", 31, 64),
    ("OLDER_ADULTS_65_PLUS", 65, 120),
)


def populate_age_groups(apps, schema_editor):
    Opportunity = apps.get_model("opportunities", "Opportunity")
    for opportunity in Opportunity.objects.only("pk", "minimum_age", "maximum_age"):
        minimum = opportunity.minimum_age
        maximum = opportunity.maximum_age
        if minimum is None and maximum is None:
            groups = ["UNSPECIFIED"]
        else:
            lower = minimum if minimum is not None else 0
            upper = maximum if maximum is not None else 120
            groups = (
                ["ALL_AGES"]
                if lower == 0 and upper == 120
                else [
                    group
                    for group, group_lower, group_upper in AGE_GROUP_RANGES
                    if lower <= group_upper and upper >= group_lower
                ]
            )
        Opportunity.objects.filter(pk=opportunity.pk).update(age_groups=groups)


class Migration(migrations.Migration):
    dependencies = [
        ("opportunities", "0007_v3_canonical_taxonomy"),
    ]

    operations = [
        migrations.AddField(
            model_name="opportunity",
            name="age_groups",
            field=django.contrib.postgres.fields.ArrayField(
                base_field=models.CharField(
                    choices=[
                        ("CHILDREN_0_12", "Children (0–12)"),
                        ("TEENAGERS_13_17", "Teenagers (13–17)"),
                        ("YOUNG_ADULTS_18_30", "Young adults (18–30)"),
                        ("ADULTS_31_64", "Adults (31–64)"),
                        ("OLDER_ADULTS_65_PLUS", "Older adults (65+)"),
                        ("ALL_AGES", "All ages"),
                        ("UNSPECIFIED", "Unspecified"),
                    ],
                    max_length=32,
                ),
                blank=True,
                default=list,
                size=None,
            ),
        ),
        migrations.RunPython(populate_age_groups, migrations.RunPython.noop),
        migrations.RemoveField(model_name="opportunity", name="summary"),
        migrations.AlterField(
            model_name="opportunity",
            name="audience_tags",
            field=django.contrib.postgres.fields.ArrayField(
                base_field=models.CharField(
                    choices=[
                        ("CHILDREN", "Children"),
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
                        ("PARENTS_CAREGIVERS", "Parents and caregivers"),
                        ("PROFESSIONALS", "Professionals"),
                        ("VOLUNTEERS", "Volunteers"),
                        ("ARTISTS_CREATIVES", "Artists and creatives"),
                        ("JOB_SEEKERS", "Job seekers"),
                        ("MIGRANTS_REFUGEES", "Migrants and refugees"),
                        ("PEOPLE_WITH_DISABILITIES", "People with disabilities"),
                        ("OTHER", "Other"),
                        ("UNSPECIFIED", "Unspecified"),
                    ],
                    max_length=32,
                ),
                blank=True,
                default=list,
                size=None,
            ),
        ),
    ]
