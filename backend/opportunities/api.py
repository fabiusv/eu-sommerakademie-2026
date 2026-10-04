from datetime import datetime

from django.http import Http404
from ninja import Router
from ninja.responses import Status
from ninja.security import django_auth

from ingestion.models import Source
from opportunities.models import AgeGroup, AudienceTag
from opportunities.schemas import (
    ApiErrorOut,
    OpportunityCreateIn,
    OpportunityOut,
    OpportunityPage,
    OpportunityValidationErrorOut,
    serialize_opportunity,
)
from opportunities.services import (
    CatalogFilters,
    OpportunityAlreadyExistsError,
    OpportunityCreationValidationError,
    create_opportunity,
    find_public_opportunity,
    query_catalog,
)

router = Router(tags=["opportunities"])


@router.post(
    "/opportunities",
    auth=django_auth,
    response={
        201: OpportunityOut,
        403: ApiErrorOut,
        409: ApiErrorOut,
        422: OpportunityValidationErrorOut,
    },
)
def post_opportunity(request, payload: OpportunityCreateIn):
    if not request.user.has_perm("opportunities.add_opportunity"):
        return Status(
            403,
            {"detail": "The opportunities.add_opportunity permission is required"},
        )
    source = Source.objects.filter(adapter_key=payload.source, enabled=True).first()
    if source is None:
        return Status(
            422,
            {
                "detail": "Opportunity validation failed",
                "errors": [
                    {
                        "field": "source",
                        "code": "unknown_source",
                        "message": "Source must identify an enabled configured source",
                        "rejected_value": payload.source,
                    }
                ],
            },
        )
    try:
        opportunity = create_opportunity(source=source, candidate=payload.to_candidate())
    except OpportunityCreationValidationError as exc:
        return Status(
            422,
            {
                "detail": str(exc),
                "errors": [error.model_dump(mode="json") for error in exc.errors],
            },
        )
    except OpportunityAlreadyExistsError as exc:
        return Status(409, {"detail": str(exc)})
    return Status(201, serialize_opportunity(opportunity))


@router.get("/opportunities", response=OpportunityPage)
def list_opportunities(
    request,
    kind: str | None = None,
    format: str | None = None,
    funding_type: str | None = None,
    audience: AudienceTag | None = None,
    age_group: AgeGroup | None = None,
    country: str | None = None,
    city: str | None = None,
    source: str | None = None,
    action_kind: str | None = None,
    query: str | None = None,
    latitude: float | None = None,
    longitude: float | None = None,
    radius: int | None = None,
    participation_mode: str | None = None,
    starts_after: datetime | None = None,
    starts_before: datetime | None = None,
    ends_after: datetime | None = None,
    ends_before: datetime | None = None,
    deadline_after: datetime | None = None,
    deadline_before: datetime | None = None,
    temporal_status: str | None = None,
    has_date: bool | None = None,
    limit: int = 20,
    offset: int = 0,
):
    page = query_catalog(
        CatalogFilters(
            kind=kind,
            format=format,
            funding_type=funding_type,
            audience=audience,
            age_group=age_group,
            country=country,
            city=city,
            source=source,
            action_kind=action_kind,
            query=query,
            latitude=latitude,
            longitude=longitude,
            radius=radius,
            participation_mode=participation_mode,
            starts_after=starts_after,
            starts_before=starts_before,
            ends_after=ends_after,
            ends_before=ends_before,
            deadline_after=deadline_after,
            deadline_before=deadline_before,
            temporal_status=temporal_status,
            has_date=has_date,
            limit=limit,
            offset=offset,
        )
    )
    return {
        "items": [serialize_opportunity(item) for item in page.items],
        "count": page.count,
        "limit": page.limit,
        "offset": page.offset,
    }


@router.get("/opportunities/{opportunity_id}", response=OpportunityOut)
def get_opportunity(request, opportunity_id: int):
    opportunity = find_public_opportunity(opportunity_id)
    if opportunity is None:
        raise Http404
    return serialize_opportunity(opportunity)
