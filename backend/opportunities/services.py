from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime

from django.contrib.gis.db.models.functions import Distance
from django.contrib.gis.geos import Point
from django.contrib.gis.measure import D
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.db.models import Case, DateTimeField, IntegerField, Q, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone

from ingestion.schemas import OpportunityCandidate, ValidationFailure, validate_candidate_content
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


@dataclass(frozen=True)
class CatalogFilters:
    kind: str | None = None
    format: str | None = None
    funding_type: str | None = None
    audience: str | None = None
    age_group: str | None = None
    country: str | None = None
    city: str | None = None
    source: str | None = None
    action_kind: str | None = None
    query: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    radius: int | None = None
    participation_mode: str | None = None
    starts_after: datetime | None = None
    starts_before: datetime | None = None
    ends_after: datetime | None = None
    ends_before: datetime | None = None
    deadline_after: datetime | None = None
    deadline_before: datetime | None = None
    temporal_status: str | None = None
    has_date: bool | None = None
    limit: int = 20
    offset: int = 0


@dataclass(frozen=True)
class CatalogPage:
    items: tuple[Opportunity, ...]
    count: int
    limit: int
    offset: int


class OpportunityAlreadyExistsError(Exception):
    pass


class OpportunityCreationValidationError(Exception):
    def __init__(self, errors: list[ValidationFailure]):
        self.errors = errors
        super().__init__("Opportunity validation failed")


@transaction.atomic
def create_opportunity(*, source, candidate: OpportunityCandidate) -> Opportunity:
    """Persist one validated candidate without invoking a source synchronization lifecycle."""
    content_errors = validate_candidate_content(candidate)
    if content_errors:
        raise OpportunityCreationValidationError(content_errors)
    if Opportunity.objects.filter(
        source=source,
        external_id=candidate.external_id,
    ).exists():
        raise OpportunityAlreadyExistsError(
            f"Opportunity '{candidate.external_id}' already exists for source "
            f"'{source.adapter_key}'"
        )

    values = candidate.model_dump(mode="python")
    external_id = values.pop("external_id")
    values["kind_classification_id"] = None
    values["action_url"] = str(values["action_url"])
    values["source_url"] = str(values["source_url"])
    values["image_url"] = str(values["image_url"]) if values["image_url"] else None
    values["source_url_hash"] = normalized_url_hash(values["source_url"])
    values["action_url_hash"] = normalized_url_hash(values["action_url"])
    opportunity = Opportunity(
        source=source,
        external_id=external_id,
        last_seen_at=timezone.now(),
        **values,
    )
    try:
        opportunity.full_clean()
        opportunity.save()
    except DjangoValidationError as exc:
        errors = [
            ValidationFailure(
                field=field,
                code="invalid",
                message=str(message),
            )
            for field, messages in exc.message_dict.items()
            for message in messages
        ]
        raise OpportunityCreationValidationError(errors) from exc
    except IntegrityError as exc:
        raise OpportunityAlreadyExistsError(
            f"Opportunity '{external_id}' already exists for source '{source.adapter_key}'"
        ) from exc

    # Direct writes participate in the same catalog deduplication policy as imports.
    from opportunities.deduplication import DuplicateChecker

    DuplicateChecker().check_and_apply(opportunity)
    return opportunity


def query_catalog(filters: CatalogFilters) -> CatalogPage:
    _validate_filters(filters)
    now = timezone.now()
    queryset = public_opportunities()
    current_without_window = Q(
        ends_at__isnull=True,
        application_deadline_at__gte=now,
    ) | Q(
        ends_at__isnull=True,
        application_deadline_at__isnull=True,
    )
    if filters.temporal_status is None:
        queryset = queryset.filter(Q(ends_at__gte=now) | current_without_window)
    elif filters.temporal_status == "ongoing":
        queryset = queryset.filter(Q(starts_at__lte=now, ends_at__gte=now) | current_without_window)
    elif filters.temporal_status == "upcoming":
        queryset = queryset.filter(starts_at__gt=now)
    elif filters.temporal_status == "ended":
        queryset = queryset.filter(
            Q(ends_at__lt=now)
            | Q(
                ends_at__isnull=True,
                application_deadline_at__lt=now,
            )
        )

    dated = (
        Q(starts_at__isnull=False)
        | Q(ends_at__isnull=False)
        | Q(application_deadline_at__isnull=False)
    )
    if filters.has_date is True:
        queryset = queryset.filter(dated)
    elif filters.has_date is False:
        queryset = queryset.exclude(dated)

    field_filters = {
        "kind": filters.kind or None,
        "country_code": filters.country.upper() if filters.country else None,
        "city__iexact": filters.city.strip() if filters.city else None,
        "action_kind": filters.action_kind or None,
        "participation_mode": filters.participation_mode or None,
        "starts_at__gte": filters.starts_after,
        "starts_at__lte": filters.starts_before,
        "ends_at__gte": filters.ends_after,
        "ends_at__lte": filters.ends_before,
        "application_deadline_at__gte": filters.deadline_after,
        "application_deadline_at__lte": filters.deadline_before,
    }
    queryset = queryset.filter(
        **{field: value for field, value in field_filters.items() if value is not None}
    )
    if filters.format:
        queryset = queryset.filter(formats__contains=[filters.format])
    if filters.funding_type:
        queryset = queryset.filter(funding_type=filters.funding_type)
    if filters.audience:
        queryset = queryset.filter(audience_tags__contains=[filters.audience])
    if filters.age_group:
        queryset = queryset.filter(age_groups__contains=[filters.age_group])
    if filters.source:
        queryset = queryset.filter(
            Q(source__adapter_key=filters.source)
            | Q(source_records__source__adapter_key=filters.source)
        ).distinct()
    if filters.query:
        search_term = filters.query.strip()
        queryset = queryset.filter(
            Q(title__icontains=search_term)
            | Q(description__icontains=search_term)
            | Q(organizer_name__icontains=search_term)
            | Q(city__icontains=search_term)
        )

    ordering = ["temporal_order", "sort_at", "id"]
    if filters.latitude is not None:
        origin = Point(filters.longitude, filters.latitude, srid=4326)
        online_modes = [ParticipationMode.ONLINE, ParticipationMode.HYBRID]
        queryset = queryset.filter(
            Q(location__distance_lte=(origin, D(m=filters.radius)))
            | Q(participation_mode__in=online_modes)
        ).annotate(distance=Distance("location", origin))
        ordering = ["temporal_order", "sort_at", "distance", "id"]

    queryset = queryset.annotate(
        temporal_order=Case(
            When(starts_at__lte=now, ends_at__gte=now, then=Value(0)),
            When(current_without_window, then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        ),
        sort_at=Coalesce(
            "starts_at",
            "application_deadline_at",
            Value(datetime.max.replace(tzinfo=timezone.get_current_timezone())),
            output_field=DateTimeField(),
        ),
    ).order_by(*ordering)
    count = queryset.count()
    items = tuple(queryset[filters.offset : filters.offset + filters.limit])
    return CatalogPage(
        items=items,
        count=count,
        limit=filters.limit,
        offset=filters.offset,
    )


def public_opportunities():
    return Opportunity.objects.select_related("source").prefetch_related(
        "source_records__source"
    ).filter(
        status=PublicationStatus.PUBLISHED,
        duplicate_of__isnull=True,
    )


def find_public_opportunity(opportunity_id: int) -> Opportunity | None:
    return public_opportunities().filter(pk=opportunity_id).first()


def find_opportunity(opportunity_id: int) -> Opportunity | None:
    return Opportunity.objects.filter(pk=opportunity_id).first()


def _validate_filters(filters: CatalogFilters) -> None:
    if not 1 <= filters.limit <= 100:
        raise ValueError("limit must be between 1 and 100")
    if not 0 <= filters.offset <= 10_000:
        raise ValueError("offset must be between 0 and 10000")
    geo_values = (filters.latitude, filters.longitude, filters.radius)
    if any(value is not None for value in geo_values) and not all(
        value is not None for value in geo_values
    ):
        raise ValueError("latitude, longitude, and radius must be supplied together")
    if filters.latitude is not None and (
        not math.isfinite(filters.latitude) or not -90 <= filters.latitude <= 90
    ):
        raise ValueError("latitude must be between -90 and 90")
    if filters.longitude is not None and (
        not math.isfinite(filters.longitude) or not -180 <= filters.longitude <= 180
    ):
        raise ValueError("longitude must be between -180 and 180")
    if filters.radius is not None and not 1 <= filters.radius <= 500_000:
        raise ValueError("radius must be between 1 and 500000 metres")
    if filters.kind and filters.kind not in OpportunityKind.values:
        raise ValueError("invalid opportunity kind")
    if filters.format and filters.format not in OpportunityFormat.values:
        raise ValueError("invalid opportunity format")
    if filters.funding_type and filters.funding_type not in FundingType.values:
        raise ValueError("invalid funding type")
    if filters.audience and filters.audience not in AudienceTag.values:
        raise ValueError("invalid audience tag")
    if filters.age_group and filters.age_group not in AgeGroup.values:
        raise ValueError("invalid age group")
    if filters.country and len(filters.country) != 2:
        raise ValueError("country must be a two-letter code")
    if filters.action_kind and filters.action_kind not in ActionKind.values:
        raise ValueError("invalid action kind")
    if filters.participation_mode and filters.participation_mode not in ParticipationMode.values:
        raise ValueError("invalid participation mode")
    if filters.query and not 2 <= len(filters.query.strip()) <= 200:
        raise ValueError("query must contain between 2 and 200 characters")
    if filters.temporal_status not in {None, "ongoing", "upcoming", "ended"}:
        raise ValueError("temporal_status must be ongoing, upcoming, or ended")
