from datetime import timedelta

import pytest
from django.conf import settings
from django.contrib.auth.models import Permission
from django.contrib.gis.geos import Point
from django.middleware.csrf import get_token
from django.test import Client, RequestFactory
from django.utils import timezone

from accounts.models import UserProfile
from interactions.models import Bookmark, Interaction, InteractionType
from opportunities.deduplication.normalization import normalized_url_hash
from opportunities.models import (
    ActionKind,
    AgeGroup,
    AudienceTag,
    FundingType,
    Opportunity,
    OpportunityFormat,
    OpportunityKind,
    ParticipationMode,
    PublicationStatus,
)

pytestmark = pytest.mark.django_db


def opportunity_create_payload(source, **changes):
    starts_at = timezone.now() + timedelta(days=1)
    values = {
        "source": source.adapter_key,
        "external_id": "api-event-1",
        "source_entity_id": "api-series-1",
        "kind": OpportunityKind.EVENT,
        "formats": [OpportunityFormat.WORKSHOP],
        "title": "API-created workshop",
        "description": "<p>A safe event description.</p>",
        "language": "en",
        "organizer_name": "CivilEU",
        "audience_tags": [AudienceTag.YOUNG_PEOPLE],
        "age_groups": [AgeGroup.YOUNG_ADULTS_18_30],
        "minimum_age": 18,
        "maximum_age": 30,
        "eligibility_summary": "Open to young adults.",
        "starts_at": starts_at.isoformat(),
        "starts_at_precision": "DATETIME",
        "ends_at": (starts_at + timedelta(hours=2)).isoformat(),
        "application_deadline_at": (starts_at - timedelta(days=1)).isoformat(),
        "application_deadline_at_precision": "DATETIME",
        "temporal_timezone": "Europe/Berlin",
        "participation_mode": ParticipationMode.IN_PERSON,
        "country_code": "de",
        "venue_name": "Community Hall",
        "city": "Berlin",
        "address": "Example Street 1, Berlin",
        "action_kind": ActionKind.REGISTER,
        "action_url": "https://example.test/register/api-event-1",
        "source_url": "https://example.test/events/api-event-1",
        "image_url": "https://example.test/images/api-event-1.jpg",
        "source_updated_at": timezone.now().isoformat(),
        "raw_payload": {"submitted_by": "integration-test"},
    }
    values.update(changes)
    return values


def grant_add_opportunity(user):
    user.user_permissions.add(Permission.objects.get(codename="add_opportunity"))
    return user


def test_create_opportunity_requires_authenticated_staff(client, user, source):
    payload = opportunity_create_payload(source)

    assert (
        client.post(
            "/v1/opportunities",
            data=payload,
            content_type="application/json",
        ).status_code
        == 401
    )

    client.force_login(user)
    response = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )

    assert response.status_code == 403
    assert (
        response.json()["detail"]
        == "The opportunities.add_opportunity permission is required"
    )
    assert not Opportunity.objects.filter(external_id="api-event-1").exists()


def test_create_opportunity_maps_candidate_fields_and_server_values(client, user, source):
    grant_add_opportunity(user)
    client.force_login(user)
    payload = opportunity_create_payload(source)

    response = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )

    assert response.status_code == 201
    opportunity = Opportunity.objects.get(external_id="api-event-1")
    assert opportunity.source == source
    assert opportunity.source_entity_id == "api-series-1"
    assert opportunity.kind == OpportunityKind.EVENT
    assert opportunity.formats == [OpportunityFormat.WORKSHOP]
    assert opportunity.title == "API-created workshop"
    assert opportunity.country_code == "DE"
    assert opportunity.raw_payload == {"submitted_by": "integration-test"}
    assert opportunity.source_url_hash == normalized_url_hash(payload["source_url"])
    assert opportunity.action_url_hash == normalized_url_hash(payload["action_url"])
    assert opportunity.last_seen_at is not None
    assert opportunity.duplicate_checked_at is not None
    assert response.json()["id"] == opportunity.pk
    assert response.json()["attributions"][0]["source_key"] == source.adapter_key


def test_create_opportunity_returns_shared_content_validation_errors(client, user, source):
    grant_add_opportunity(user)
    client.force_login(user)
    payload = opportunity_create_payload(
        source,
        description="<script>alert('unsafe')</script><p>Safe text</p>",
        country_code="ZZ",
        participation_mode=ParticipationMode.ONLINE,
    )

    response = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )

    assert response.status_code == 422
    assert response.json()["detail"] == "Opportunity validation failed"
    errors = {error["code"]: error for error in response.json()["errors"]}
    assert errors["invalid_country"]["field"] == "country_code"
    assert errors["unsafe_html"]["field"] == "description"
    assert errors["online_location_conflict"]["field"] == "participation_mode"
    assert not Opportunity.objects.filter(external_id="api-event-1").exists()


def test_create_opportunity_returns_descriptive_candidate_errors(client, user, source):
    grant_add_opportunity(user)
    client.force_login(user)
    starts_at = timezone.now() + timedelta(days=2)
    payload = opportunity_create_payload(
        source,
        starts_at=starts_at.isoformat(),
        ends_at=(starts_at - timedelta(hours=1)).isoformat(),
    )

    response = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )

    assert response.status_code == 422
    assert "ends_at cannot be before starts_at" in str(response.json()["detail"])


def test_create_opportunity_rejects_unknown_source_and_duplicate_id(client, user, source):
    grant_add_opportunity(user)
    client.force_login(user)
    payload = opportunity_create_payload(source)

    unknown_source = client.post(
        "/v1/opportunities",
        data={**payload, "source": "missing.v1"},
        content_type="application/json",
    )
    assert unknown_source.status_code == 422
    assert unknown_source.json()["errors"][0]["code"] == "unknown_source"

    first = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )
    duplicate = client.post(
        "/v1/opportunities",
        data=payload,
        content_type="application/json",
    )

    assert first.status_code == 201
    assert duplicate.status_code == 409
    assert "api-event-1" in duplicate.json()["detail"]


def test_create_opportunity_openapi_marks_only_canonical_inputs_required(client):
    schema = client.get("/v1/openapi.json").json()["components"]["schemas"]
    create_schema = schema["OpportunityCreateIn"]

    assert set(create_schema["required"]) == {
        "source",
        "external_id",
        "kind",
        "title",
        "audience_tags",
        "age_groups",
        "participation_mode",
        "action_kind",
        "action_url",
        "source_url",
    }
    assert "description" not in create_schema["required"]
    assert "starts_at" not in create_schema["required"]
    assert "raw_payload" not in create_schema["required"]


def clone_opportunity(opportunity, **changes):
    values = {
        field.name: getattr(opportunity, field.name)
        for field in Opportunity._meta.fields
        if field.name
        not in {
            "id",
            "created_at",
            "updated_at",
        }
    }
    values.update(changes)
    return Opportunity.objects.create(**values)


def test_catalog_defaults_to_current_and_excludes_withdrawn(client, opportunity):
    now = timezone.now()
    clone_opportunity(
        opportunity,
        external_id="ended",
        title="Ended",
        starts_at=now - timedelta(days=2),
        ends_at=now - timedelta(days=1),
    )
    clone_opportunity(
        opportunity,
        external_id="withdrawn",
        title="Withdrawn",
        status=PublicationStatus.WITHDRAWN,
    )

    response = client.get("/v1/opportunities")
    assert response.status_code == 200
    assert [item["title"] for item in response.json()["items"]] == ["Current civic event"]

    response = client.get("/v1/opportunities", {"temporal_status": "ended"})
    assert response.json()["items"][0]["title"] == "Ended"


def test_catalog_uses_application_deadlines_for_non_events(client, opportunity):
    now = timezone.now()
    clone_opportunity(
        opportunity,
        external_id="open-programme",
        kind=OpportunityKind.PROGRAMME,
        kind_classification=None,
        title="Open programme",
        starts_at=None,
        ends_at=None,
        application_deadline_at=now + timedelta(days=7),
    )
    clone_opportunity(
        opportunity,
        external_id="closed-programme",
        kind=OpportunityKind.PROGRAMME,
        kind_classification=None,
        title="Closed programme",
        starts_at=None,
        ends_at=None,
        application_deadline_at=now - timedelta(days=1),
    )

    response = client.get("/v1/opportunities")
    titles = {item["title"] for item in response.json()["items"]}
    assert "Open programme" in titles
    assert "Closed programme" not in titles
    open_programme = next(
        item for item in response.json()["items"] if item["title"] == "Open programme"
    )
    assert open_programme["starts_at"] is None
    assert open_programme["application_deadline_at"].endswith(("Z", "+00:00"))

    response = client.get("/v1/opportunities", {"temporal_status": "ended"})
    assert "Closed programme" in {item["title"] for item in response.json()["items"]}


def test_catalog_filters_by_presence_of_any_date(client, opportunity):
    now = timezone.now()
    clone_opportunity(
        opportunity,
        external_id="dated-programme",
        title="Dated programme",
        starts_at=None,
        ends_at=None,
        application_deadline_at=now + timedelta(days=7),
    )
    clone_opportunity(
        opportunity,
        external_id="undated-programme",
        title="Undated programme",
        starts_at=None,
        ends_at=None,
        application_deadline_at=None,
    )

    response = client.get("/v1/opportunities", {"has_date": "true"})
    assert response.status_code == 200
    assert {item["title"] for item in response.json()["items"]} == {
        "Current civic event",
        "Dated programme",
    }

    response = client.get("/v1/opportunities", {"has_date": "false"})
    assert response.status_code == 200
    assert [item["title"] for item in response.json()["items"]] == ["Undated programme"]


def test_catalog_returns_canonical_language_precision_and_attributions(client, opportunity):
    response = client.get("/v1/opportunities")
    assert response.status_code == 200
    item = response.json()["items"][0]
    assert item["language"] == "en"
    assert item["kind"] == OpportunityKind.EVENT
    assert item["formats"] == [OpportunityFormat.DIALOGUE]
    assert item["age_groups"] == [AgeGroup.UNSPECIFIED]
    assert "summary" not in item
    assert item["temporal_timezone"] == "UTC"
    assert item["starts_at"].endswith(("Z", "+00:00"))
    assert item["attributions"][0]["source_key"] == "eu_youth_events.v1"
    assert item["attributions"][0]["name"] == "European Youth Portal"


def test_catalog_filters_primary_kind_and_format(client, opportunity):
    clone_opportunity(
        opportunity,
        external_id="debate",
        title="Policy debate",
        kind=OpportunityKind.EVENT,
        formats=[OpportunityFormat.DEBATE],
    )
    response = client.get("/v1/opportunities", {"format": OpportunityFormat.DEBATE})
    assert response.status_code == 200
    assert [item["title"] for item in response.json()["items"]] == ["Policy debate"]

    assert client.get("/v1/opportunities", {"kind": "EVENT"}).status_code == 200
    assert client.get("/v1/opportunities", {"kind": "DEBATE"}).status_code == 422
    assert client.get("/v1/opportunities", {"kind": "PETITION"}).status_code == 422


def test_catalog_filters_funding_and_audience_facets(client, opportunity):
    clone_opportunity(
        opportunity,
        external_id="student-grant",
        title="Student grant",
        kind=OpportunityKind.FUNDING,
        formats=[],
        funding_type=FundingType.GRANT,
        audience_tags=[AudienceTag.STUDENTS],
        age_groups=[AgeGroup.YOUNG_ADULTS_18_30],
        minimum_age=18,
        maximum_age=30,
    )

    funding = client.get("/v1/opportunities", {"funding_type": FundingType.GRANT})
    audience = client.get("/v1/opportunities", {"audience": AudienceTag.STUDENTS})
    age_group = client.get(
        "/v1/opportunities", {"age_group": AgeGroup.YOUNG_ADULTS_18_30}
    )

    assert [item["title"] for item in funding.json()["items"]] == ["Student grant"]
    assert [item["title"] for item in audience.json()["items"]] == ["Student grant"]
    assert [item["title"] for item in age_group.json()["items"]] == ["Student grant"]
    assert client.get("/v1/opportunities", {"funding_type": "PRIZE"}).status_code == 422
    assert client.get("/v1/opportunities", {"audience": "VOTERS"}).status_code == 422
    assert client.get("/v1/opportunities", {"age_group": "YOUTH"}).status_code == 422


def test_openapi_exposes_v3_filters_and_removes_source_language_filter(client):
    response = client.get("/v1/openapi.json")
    parameters = response.json()["paths"]["/v1/opportunities"]["get"]["parameters"]
    names = {parameter["name"] for parameter in parameters}

    assert {"kind", "format", "funding_type", "audience", "age_group"} <= names
    assert "language" not in names

    schemas = response.json()["components"]["schemas"]
    assert schemas["AgeGroup"]["enum"] == list(AgeGroup.values)
    assert schemas["AudienceTag"]["enum"] == list(AudienceTag.values)
    assert "summary" not in schemas["OpportunityOut"]["properties"]


def test_catalog_filters_existing_useful_properties(client, opportunity):
    opportunity.city = "Brussels"
    opportunity.action_kind = ActionKind.APPLY
    opportunity.save(update_fields=("city", "action_kind", "updated_at"))

    matching_filters = (
        {"city": "brussels"},
        {"source": "eu_youth_events.v1"},
        {"action_kind": ActionKind.APPLY},
        {"query": "civic event"},
        {"ends_after": (timezone.now() - timedelta(days=1)).isoformat()},
    )
    for filters in matching_filters:
        response = client.get("/v1/opportunities", filters)
        assert response.status_code == 200
        assert response.json()["count"] == 1

    assert client.get("/v1/opportunities", {"query": "x"}).status_code == 422
    assert client.get("/v1/opportunities", {"action_kind": "INVALID"}).status_code == 422


def test_radius_includes_nearby_and_online_but_not_ungeocoded_in_person(client, opportunity):
    opportunity.location = Point(4.3517, 50.8503, srid=4326)
    opportunity.save(update_fields=("location", "updated_at"))
    clone_opportunity(
        opportunity,
        external_id="ungeocoded",
        title="Ungeocoded",
        location=None,
    )
    clone_opportunity(
        opportunity,
        external_id="online",
        title="Online",
        location=None,
        participation_mode=ParticipationMode.ONLINE,
    )
    response = client.get(
        "/v1/opportunities",
        {"latitude": 50.8503, "longitude": 4.3517, "radius": 1_000},
    )
    assert response.status_code == 200
    assert {item["title"] for item in response.json()["items"]} == {
        "Current civic event",
        "Online",
    }


def test_radius_parameters_are_all_or_nothing(client):
    response = client.get("/v1/opportunities", {"latitude": 50.0})
    assert response.status_code == 422


def test_radius_rejects_non_finite_coordinates(client):
    response = client.get(
        "/v1/opportunities",
        {"latitude": "nan", "longitude": 4.0, "radius": 1_000},
    )
    assert response.status_code == 422


def test_preferences_require_auth_and_validate_timezone(client, user):
    assert client.get("/v1/users/me/preferences").status_code == 401
    client.force_login(user)
    response = client.patch(
        "/v1/users/me/preferences",
        data={"timezone": "Europe/Berlin", "latitude": 52.52, "longitude": 13.405},
        content_type="application/json",
    )
    assert response.status_code == 200
    assert response.json()["timezone"] == "Europe/Berlin"
    assert UserProfile.objects.get(user=user).location.x == pytest.approx(13.405)

    response = client.patch(
        "/v1/users/me/preferences",
        data={"timezone": "Not/AZone"},
        content_type="application/json",
    )
    assert response.status_code == 422


def test_bookmarks_are_idempotent_and_record_save_unsave(client, user, opportunity):
    client.force_login(user)
    path = f"/v1/bookmarks/{opportunity.pk}"
    assert client.put(path, data={}, content_type="application/json").status_code == 201
    assert client.put(path, data={}, content_type="application/json").status_code == 200
    assert Bookmark.objects.count() == 1
    assert Interaction.objects.filter(interaction_type=InteractionType.SAVE).count() == 1

    assert client.delete(path).status_code == 204
    assert client.delete(path).status_code == 204
    assert Interaction.objects.filter(interaction_type=InteractionType.UNSAVE).count() == 1


def test_bookmarks_retain_withdrawn_opportunities(client, user, opportunity):
    client.force_login(user)
    path = f"/v1/bookmarks/{opportunity.pk}"
    assert client.put(path, data={}, content_type="application/json").status_code == 201

    opportunity.status = PublicationStatus.WITHDRAWN
    opportunity.save(update_fields=("status", "updated_at"))

    response = client.get("/v1/bookmarks")

    assert response.status_code == 200
    assert response.json()["count"] == 1
    assert response.json()["items"][0]["opportunity"]["status"] == PublicationStatus.WITHDRAWN
    assert client.get(f"/v1/opportunities/{opportunity.pk}").status_code == 404
    assert client.delete(path).status_code == 204


def test_interactions_accept_anonymous_batches(client, opportunity):
    response = client.post(
        "/v1/interactions",
        data={
            "events": [
                {
                    "opportunity_id": opportunity.pk,
                    "interaction_type": "IMPRESSION",
                    "context": {"position": 1, "algorithm": "mvp-deterministic-v1"},
                },
                {
                    "opportunity_id": opportunity.pk,
                    "interaction_type": "OPEN",
                    "context": {},
                },
            ]
        },
        content_type="application/json",
    )
    assert response.status_code == 201
    assert response.json() == {"created": 2}
    assert Interaction.objects.filter(user=None).count() == 2


def test_authenticated_interactions_require_csrf(user, opportunity):
    client = Client(enforce_csrf_checks=True)
    client.force_login(user)

    response = client.post(
        "/v1/interactions",
        data={
            "events": [
                {
                    "opportunity_id": opportunity.pk,
                    "interaction_type": "OPEN",
                    "context": {},
                }
            ]
        },
        content_type="application/json",
    )

    assert response.status_code == 403
    assert not Interaction.objects.exists()

    csrf_request = RequestFactory().get("/")
    csrf_token = get_token(csrf_request)
    client.cookies[settings.CSRF_COOKIE_NAME] = csrf_request.META["CSRF_COOKIE"]
    response = client.post(
        "/v1/interactions",
        data={
            "events": [
                {
                    "opportunity_id": opportunity.pk,
                    "interaction_type": "OPEN",
                    "context": {},
                }
            ]
        },
        content_type="application/json",
        headers={"X-CSRFToken": csrf_token},
    )

    assert response.status_code == 201
    assert Interaction.objects.filter(user=user).count() == 1


def test_withdrawn_detail_is_not_public(client, opportunity):
    opportunity.status = PublicationStatus.WITHDRAWN
    opportunity.save(update_fields=("status", "updated_at"))
    assert client.get(f"/v1/opportunities/{opportunity.pk}").status_code == 404
