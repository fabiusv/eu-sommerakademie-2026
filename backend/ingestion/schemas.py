from __future__ import annotations

import hashlib
import json
import re
from datetime import datetime, time
from enum import StrEnum
from typing import Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator, model_validator

from ingestion.html import sanitize_html
from opportunities.models import (
    ActionKind,
    AgeGroup,
    AudienceTag,
    FundingType,
    OpportunityFormat,
    OpportunityKind,
    ParticipationMode,
    TemporalPrecision,
    age_groups_for_range,
)

BCP47_RE = re.compile(r"^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$")
ISO_COUNTRY_CODES = frozenset(
    "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM "
    "BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX "
    "CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH "
    "GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT "
    "JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC "
    "MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL "
    "NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB "
    "SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM "
    "TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW".split()
)


class SourceDocument(BaseModel):
    """One already-segmented source opportunity with all extraction provenance."""

    model_config = ConfigDict(extra="forbid")

    external_id: str = Field(min_length=1, max_length=255)
    source_entity_id: str | None = Field(default=None, min_length=1, max_length=255)
    source_language: str = Field(min_length=2, max_length=16)
    source_url: HttpUrl = Field(max_length=1000)
    source_updated_at: datetime | None = None
    raw_payload: dict[str, Any]
    readable_text: str = Field(min_length=1, max_length=100_000)
    structured_values: dict[str, Any] = Field(default_factory=dict)
    allowed_urls: list[HttpUrl] = Field(default_factory=list)
    parser_key: str = Field(min_length=1, max_length=100)
    parser_version: str = Field(min_length=1, max_length=100)
    policy_version: str = Field(min_length=1, max_length=100)
    normalization_mode: Literal["source_specific", "generic"] = "source_specific"

    @field_validator("source_language")
    @classmethod
    def valid_source_language(cls, value: str) -> str:
        value = value.strip()
        if not BCP47_RE.fullmatch(value):
            raise ValueError("source_language must be a BCP-47 language tag")
        parts = value.split("-")
        return "-".join(
            [parts[0].lower(), *(part.upper() if len(part) == 2 else part for part in parts[1:])]
        )

    @field_validator("source_updated_at")
    @classmethod
    def aware_source_timestamp(cls, value: datetime | None) -> datetime | None:
        if value is not None and value.tzinfo is None:
            raise ValueError("source_updated_at must be timezone-aware")
        return value

    @model_validator(mode="after")
    def source_url_is_allowed(self):
        source_url = canonical_url(self.source_url)
        known = {canonical_url(url) for url in self.allowed_urls}
        if source_url not in known:
            self.allowed_urls.insert(0, self.source_url)
        return self

    @property
    def document_hash(self) -> str:
        payload = self.model_dump(mode="json", exclude={"policy_version"})
        encoded = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
        return hashlib.sha256(encoded).hexdigest()


class FieldOrigin(StrEnum):
    EXPLICIT = "EXPLICIT"
    INFERRED = "INFERRED"
    TRANSLATED = "TRANSLATED"


class ProducingStage(StrEnum):
    HARD_MAPPING = "HARD_MAPPING"
    SIMPLE = "SIMPLE"
    SEMANTIC = "SEMANTIC"
    GENERIC = "GENERIC"


class FieldProvenance(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field: str = Field(min_length=1, max_length=100)
    origin: FieldOrigin
    confidence: float = Field(ge=0, le=1)
    source_path: str | None = Field(max_length=500)
    evidence_quote: str | None = Field(max_length=1000)
    stage: ProducingStage


class OpportunityCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    external_id: str = Field(min_length=1, max_length=255)
    source_entity_id: str | None = Field(default=None, min_length=1, max_length=255)
    kind: OpportunityKind
    formats: list[OpportunityFormat] = Field(default_factory=list)
    funding_type: FundingType | None = None
    kind_classification_id: int | None = None
    title: str = Field(min_length=1, max_length=500)
    description: str = ""
    language: str = Field(default="en", min_length=2, max_length=16)
    organizer_name: str | None = Field(default=None, max_length=255)
    audience_tags: list[AudienceTag] = Field(min_length=1)
    age_groups: list[AgeGroup] = Field(min_length=1)
    minimum_age: int | None = Field(default=None, ge=0, le=120)
    maximum_age: int | None = Field(default=None, ge=0, le=120)
    eligibility_summary: str = Field(default="", max_length=2000)
    starts_at: datetime | None = None
    starts_at_precision: TemporalPrecision = TemporalPrecision.UNKNOWN
    ends_at: datetime | None = None
    application_deadline_at: datetime | None = None
    application_deadline_at_precision: TemporalPrecision = TemporalPrecision.UNKNOWN
    temporal_timezone: str = Field(default="UTC", min_length=1, max_length=64)
    participation_mode: ParticipationMode
    country_code: str | None = Field(default=None, min_length=2, max_length=2)
    venue_name: str | None = Field(default=None, max_length=255)
    city: str | None = Field(default=None, max_length=255)
    address: str | None = None
    action_kind: ActionKind
    action_url: HttpUrl = Field(max_length=1000)
    source_url: HttpUrl = Field(max_length=1000)
    image_url: HttpUrl | None = Field(default=None, max_length=1000)
    source_updated_at: datetime | None = None
    raw_payload: dict[str, Any]

    @field_validator(
        "title",
        "organizer_name",
        "venue_name",
        "city",
        "address",
        mode="before",
    )
    @classmethod
    def normalized_text(cls, value: object) -> object:
        if not isinstance(value, str):
            return value
        normalized = " ".join(value.split())
        return normalized or None

    @field_validator("eligibility_summary", mode="before")
    @classmethod
    def normalized_required_text(cls, value: object) -> object:
        return " ".join(value.split()) if isinstance(value, str) else value

    @field_validator("description", mode="before")
    @classmethod
    def normalized_description(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value

    @field_validator("language")
    @classmethod
    def canonical_language_is_english(cls, value: str) -> str:
        if value.lower() != "en":
            raise ValueError("canonical language must be English")
        return "en"

    @field_validator("country_code")
    @classmethod
    def normalized_country(cls, value: str | None) -> str | None:
        if value is None:
            return None
        value = value.upper()
        if not value.isalpha():
            raise ValueError("country_code must contain two letters")
        return value

    @field_validator("formats", "audience_tags", "age_groups")
    @classmethod
    def unique_facets(cls, value: list[Any]) -> list[Any]:
        if len(value) != len(set(value)):
            raise ValueError("facet values must be unique")
        return value

    @model_validator(mode="after")
    def coherent_values(self):
        if (self.starts_at is None) != (self.ends_at is None):
            raise ValueError("starts_at and ends_at must be supplied together")
        timestamps = (self.starts_at, self.ends_at, self.application_deadline_at)
        if any(value is not None and value.tzinfo is None for value in timestamps):
            raise ValueError("canonical timestamps must be timezone-aware")
        if self.starts_at is not None and self.ends_at < self.starts_at:
            raise ValueError("ends_at cannot be before starts_at")
        try:
            temporal_zone = ZoneInfo(self.temporal_timezone)
        except ZoneInfoNotFoundError as exc:
            raise ValueError("temporal_timezone must be a valid IANA timezone") from exc
        if self.starts_at is None and self.starts_at_precision != TemporalPrecision.UNKNOWN:
            raise ValueError("starts_at_precision requires starts_at")
        if self.application_deadline_at is None and (
            self.application_deadline_at_precision != TemporalPrecision.UNKNOWN
        ):
            raise ValueError("application_deadline_at_precision requires application_deadline_at")
        if self.starts_at_precision == TemporalPrecision.DATE and self.starts_at is not None:
            start_time = self.starts_at.astimezone(temporal_zone).timetz().replace(tzinfo=None)
            end_time = self.ends_at.astimezone(temporal_zone).timetz().replace(tzinfo=None)
            if start_time != time.min:
                raise ValueError("DATE starts_at must be the local start-of-day boundary")
            if end_time != time.max:
                raise ValueError("DATE ends_at must be the local end-of-day boundary")
        if (
            self.application_deadline_at_precision == TemporalPrecision.DATE
            and self.application_deadline_at is not None
        ):
            deadline_time = (
                self.application_deadline_at.astimezone(temporal_zone)
                .timetz()
                .replace(tzinfo=None)
            )
            if deadline_time != time.max:
                raise ValueError("DATE application deadline must be the local end-of-day boundary")
        if self.minimum_age is not None and self.maximum_age is not None:
            if self.minimum_age > self.maximum_age:
                raise ValueError("minimum_age cannot exceed maximum_age")
        if AudienceTag.UNSPECIFIED in self.audience_tags and len(self.audience_tags) != 1:
            raise ValueError("UNSPECIFIED must be the only audience tag")
        if AgeGroup.UNSPECIFIED in self.age_groups and len(self.age_groups) != 1:
            raise ValueError("UNSPECIFIED must be the only age group")
        if AgeGroup.ALL_AGES in self.age_groups and len(self.age_groups) != 1:
            raise ValueError("ALL_AGES must be the only age group")
        if self.minimum_age is not None or self.maximum_age is not None:
            expected_age_groups = age_groups_for_range(self.minimum_age, self.maximum_age)
            if set(self.age_groups) != set(expected_age_groups):
                raise ValueError(
                    "age_groups must exactly match the exhaustive bands intersecting the age range"
                )
        if self.funding_type is not None and self.kind != OpportunityKind.FUNDING:
            raise ValueError("funding_type is only valid for FUNDING opportunities")
        return self


class NormalizationEnvelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate: OpportunityCandidate
    provenance: list[FieldProvenance]


class ValidationFailure(BaseModel):
    model_config = ConfigDict(extra="forbid")

    field: str
    code: str
    message: str
    rejected_value: Any = None


def validate_candidate_content(candidate: OpportunityCandidate) -> list[ValidationFailure]:
    """Apply final canonical-content checks shared by ingestion and direct API writes."""
    failures: list[ValidationFailure] = []
    if candidate.country_code and candidate.country_code not in ISO_COUNTRY_CODES:
        failures.append(
            ValidationFailure(
                field="country_code",
                code="invalid_country",
                message="Country code is not ISO 3166-1 alpha-2",
                rejected_value=candidate.country_code,
            )
        )
    if sanitize_html(candidate.description) != candidate.description:
        failures.append(
            ValidationFailure(
                field="description",
                code="unsafe_html",
                message="Description contains HTML outside the safe allowlist",
                rejected_value=candidate.description,
            )
        )
    location_values = (
        candidate.country_code,
        candidate.venue_name,
        candidate.city,
        candidate.address,
    )
    has_location = any(location_values)
    if candidate.participation_mode == ParticipationMode.ONLINE and has_location:
        failures.append(
            ValidationFailure(
                field="participation_mode",
                code="online_location_conflict",
                message="An online-only opportunity cannot have a physical venue",
                rejected_value=candidate.participation_mode,
            )
        )
    if candidate.participation_mode in {
        ParticipationMode.IN_PERSON,
        ParticipationMode.HYBRID,
    } and not has_location:
        failures.append(
            ValidationFailure(
                field="participation_mode",
                code="physical_location_missing",
                message="In-person or hybrid participation requires physical location evidence",
                rejected_value=candidate.participation_mode,
            )
        )
    return failures


def canonical_url(value: HttpUrl | str) -> str:
    return str(value).rstrip("/")
