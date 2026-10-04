from datetime import datetime
from typing import Any

from ninja import Schema
from pydantic import Field

from ingestion.schemas import OpportunityCandidate
from opportunities.models import AgeGroup, AudienceTag, Opportunity


class AttributionOut(Schema):
    source_key: str
    name: str
    text: str
    url: str


class LocationOut(Schema):
    latitude: float
    longitude: float


class OpportunityOut(Schema):
    id: int
    status: str
    kind: str
    formats: list[str]
    funding_type: str | None
    title: str
    description: str
    language: str
    organizer_name: str | None
    audience_tags: list[AudienceTag]
    age_groups: list[AgeGroup]
    minimum_age: int | None
    maximum_age: int | None
    eligibility_summary: str
    starts_at: datetime | None
    starts_at_precision: str
    ends_at: datetime | None
    application_deadline_at: datetime | None
    application_deadline_at_precision: str
    temporal_timezone: str
    participation_mode: str
    country_code: str | None
    venue_name: str | None
    city: str | None
    address: str | None
    location: LocationOut | None
    action_kind: str
    action_url: str
    source_url: str
    image_url: str | None
    attributions: list[AttributionOut]


class OpportunityPage(Schema):
    items: list[OpportunityOut]
    count: int
    limit: int
    offset: int


class OpportunityCreateIn(OpportunityCandidate, Schema):
    """A direct-write candidate using the same contract as source importers."""

    source: str = Field(
        min_length=1,
        max_length=100,
        description="Adapter key of the enabled source that owns this opportunity",
    )
    kind_classification_id: None = None
    raw_payload: dict[str, Any] = Field(default_factory=dict)

    def to_candidate(self) -> OpportunityCandidate:
        values = self.model_dump(mode="python", exclude={"source"})
        if "raw_payload" not in self.model_fields_set:
            values["raw_payload"] = self.model_dump(
                mode="json",
                exclude={"source", "kind_classification_id", "raw_payload"},
            )
        return OpportunityCandidate.model_validate(values)


class ApiErrorOut(Schema):
    detail: str


class ValidationIssueOut(Schema):
    field: str
    code: str
    message: str
    rejected_value: Any = None


class OpportunityValidationErrorOut(ApiErrorOut):
    errors: list[ValidationIssueOut]


def serialize_opportunity(opportunity: Opportunity) -> dict[str, object]:
    point = opportunity.location
    return {
        "id": opportunity.pk,
        "status": opportunity.status,
        "kind": opportunity.kind,
        "formats": opportunity.formats,
        "funding_type": opportunity.funding_type,
        "title": opportunity.title,
        "description": opportunity.description,
        "language": opportunity.language,
        "organizer_name": opportunity.organizer_name,
        "audience_tags": opportunity.audience_tags,
        "age_groups": opportunity.age_groups,
        "minimum_age": opportunity.minimum_age,
        "maximum_age": opportunity.maximum_age,
        "eligibility_summary": opportunity.eligibility_summary,
        "starts_at": opportunity.starts_at,
        "starts_at_precision": opportunity.starts_at_precision,
        "ends_at": opportunity.ends_at,
        "application_deadline_at": opportunity.application_deadline_at,
        "application_deadline_at_precision": opportunity.application_deadline_at_precision,
        "temporal_timezone": opportunity.temporal_timezone,
        "participation_mode": opportunity.participation_mode,
        "country_code": opportunity.country_code,
        "venue_name": opportunity.venue_name,
        "city": opportunity.city,
        "address": opportunity.address,
        "location": {"latitude": point.y, "longitude": point.x} if point else None,
        "action_kind": opportunity.action_kind,
        "action_url": opportunity.action_url,
        "source_url": opportunity.source_url,
        "image_url": opportunity.image_url,
        "attributions": _attributions(opportunity),
    }


def _attributions(opportunity: Opportunity) -> list[dict[str, str]]:
    sources = {
        record.source.adapter_key: record.source
        for record in opportunity.source_records.all()
        if record.status == "PUBLISHED"
    }
    if not sources:
        sources[opportunity.source.adapter_key] = opportunity.source
    return [
        {
            "source_key": source.adapter_key,
            "name": source.attribution_name,
            "text": source.attribution_text,
            "url": source.attribution_url,
        }
        for source in sorted(sources.values(), key=lambda item: item.adapter_key)
    ]
