from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from django.conf import settings
from pydantic import BaseModel, ConfigDict, Field, HttpUrl, ValidationError

from ingestion.html import sanitize_html
from ingestion.models import (
    NormalizationAttempt,
    NormalizationAttemptStatus,
    NormalizationStage,
    SourceRecord,
)
from ingestion.schemas import (
    ISO_COUNTRY_CODES,
    FieldOrigin,
    FieldProvenance,
    NormalizationEnvelope,
    OpportunityCandidate,
    ProducingStage,
    SourceDocument,
    ValidationFailure,
    canonical_url,
    validate_candidate_content,
)
from llm.provider import LLMProviderError, configured_llm_provider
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

PROMPT_VERSION = "normalization-v3.3"
KIND_RULES = (
    "Choose exactly one primary kind in this fixed priority: a judged entry is COMPETITION; "
    "primarily financial support is FUNDING; unpaid contribution is VOLUNTEERING; a defined "
    "role or membership is RECRUITMENT; defining mobility or reciprocity is EXCHANGE; bounded "
    "attendance is EVENT; sustained structured participation is PROGRAMME; otherwise OTHER."
)

AUDIENCE_RULES = (
    "audience_tags must contain one or more exact enum values. Use GENERAL_PUBLIC only when "
    "the opportunity is explicitly open to everyone; use OTHER for a clearly evidenced audience "
    "outside the enum; use UNSPECIFIED alone when the audience is not established. UNSPECIFIED "
    "may never be combined with another tag."
)

AGE_GROUP_RULES = (
    "age_groups uses exhaustive filter bands: CHILDREN_0_12, TEENAGERS_13_17, "
    "YOUNG_ADULTS_18_30, ADULTS_31_64, and OLDER_ADULTS_65_PLUS. When minimum_age or "
    "maximum_age is present, include every band that intersects that range. Use ALL_AGES alone "
    "only for explicitly unrestricted ages. Use UNSPECIFIED alone when age is not established."
)

SUMMARY_SECTION_RE = re.compile(
    r"executive\s+summary|<h[1-6][^>]*>\s*summary\s*</h[1-6]>",
    re.IGNORECASE,
)


@dataclass(frozen=True)
class SourceNormalizationPolicy:
    key: str
    version: str
    trust_priority: int
    inferable_fields: frozenset[str]


SOURCE_POLICIES = {
    "eu_youth_events.v1": SourceNormalizationPolicy(
        key="eu_youth_events.v1",
        version="eyp-v3.1",
        trust_priority=100,
        inferable_fields=frozenset(
            {
                "description",
                "kind",
                "formats",
                "funding_type",
                "audience_tags",
                "age_groups",
                "minimum_age",
                "maximum_age",
                "eligibility_summary",
            }
        ),
    ),
    "eurodesk_learning.v1": SourceNormalizationPolicy(
        key="eurodesk_learning.v1",
        version="eurodesk-v3.1",
        trust_priority=100,
        inferable_fields=frozenset(
            {
                "description",
                "kind",
                "formats",
                "funding_type",
                "audience_tags",
                "age_groups",
                "minimum_age",
                "maximum_age",
                "eligibility_summary",
                "participation_mode",
                "country_code",
            }
        ),
    ),
}


class SimpleFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=500)
    organizer_name: str | None = Field(max_length=255)
    venue_name: str | None = Field(max_length=255)
    city: str | None = Field(max_length=255)
    address: str | None
    provenance: list[FieldProvenance]


class SemanticFields(BaseModel):
    model_config = ConfigDict(extra="forbid")

    description: str
    kind: OpportunityKind
    formats: list[OpportunityFormat]
    funding_type: FundingType | None
    audience_tags: list[AudienceTag] = Field(min_length=1)
    age_groups: list[AgeGroup] = Field(min_length=1)
    minimum_age: int | None = Field(ge=0, le=120)
    maximum_age: int | None = Field(ge=0, le=120)
    eligibility_summary: str = Field(max_length=2000)
    participation_mode: ParticipationMode | None
    country_code: str | None = Field(min_length=2, max_length=2)
    provenance: list[FieldProvenance]


class GenericFields(SemanticFields):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=500)
    organizer_name: str | None = Field(max_length=255)
    starts_at: datetime | None
    starts_at_precision: TemporalPrecision
    ends_at: datetime | None
    application_deadline_at: datetime | None
    application_deadline_at_precision: TemporalPrecision
    temporal_timezone: str = Field(min_length=1, max_length=64)
    participation_mode: ParticipationMode
    country_code: str | None = Field(min_length=2, max_length=2)
    venue_name: str | None = Field(max_length=255)
    city: str | None = Field(max_length=255)
    address: str | None
    action_kind: ActionKind
    action_url: HttpUrl = Field(max_length=1000)
    image_url: HttpUrl | None = Field(max_length=1000)


@dataclass(frozen=True)
class NormalizationOutcome:
    envelope: NormalizationEnvelope | None
    errors: list[ValidationFailure]
    attempts: int
    cached: int

    @property
    def accepted(self) -> bool:
        return self.envelope is not None


class NormalizationService:
    """Versioned normalization with content-addressed caching and bounded repair."""

    def __init__(self, provider=None, *, bypass_cache: bool = False):
        self.provider = (
            configured_llm_provider()
            if provider is None
            else (None if provider is False else provider)
        )
        self.max_attempts = settings.NORMALIZATION_MAX_CORRECTIVE_ATTEMPTS + 1
        self.bypass_cache = bypass_cache

    def normalize(
        self,
        document: SourceDocument,
        *,
        source_record: SourceRecord | None = None,
    ) -> NormalizationOutcome:
        if document.normalization_mode == "generic":
            return self._normalize_generic(document, source_record)
        policy = SOURCE_POLICIES.get(document.parser_key)
        if policy is None:
            return NormalizationOutcome(
                envelope=None,
                errors=[
                    ValidationFailure(
                        field="parser_key",
                        code="unknown_source_policy",
                        message=f"No reviewed normalization policy for {document.parser_key}",
                        rejected_value=document.parser_key,
                    )
                ],
                attempts=0,
                cached=0,
            )
        if document.policy_version != policy.version:
            return NormalizationOutcome(
                envelope=None,
                errors=[
                    ValidationFailure(
                        field="policy_version",
                        code="policy_version_mismatch",
                        message="Reader and normalizer policy versions differ",
                        rejected_value=document.policy_version,
                    )
                ],
                attempts=0,
                cached=0,
            )
        return self._normalize_specific(document, policy, source_record)

    def _normalize_specific(self, document, policy, source_record):
        simple_prompt = json.dumps(
            {
                "source_language": document.source_language,
                "source_fields": document.structured_values.get("source_fields", {}),
                "instruction": (
                    "Return faithful normalized English values. Do not add facts. For each "
                    "non-null value provide provenance with stage SIMPLE and a source path or "
                    "verbatim evidence quote. A text evidence_quote must be copied as an exact "
                    "contiguous substring from the source field, in its original language; never "
                    "translate or paraphrase evidence. Use TRANSLATED when the canonical value "
                    "is translated from a non-English source."
                ),
            },
            ensure_ascii=False,
        )
        simple, simple_errors, simple_attempts, simple_cached = self._run_stage(
            document=document,
            source_record=source_record,
            policy=policy,
            stage=NormalizationStage.SIMPLE,
            output_model=SimpleFields,
            model=settings.NORMALIZATION_SIMPLE_MODEL,
            reasoning_effort=settings.NORMALIZATION_SIMPLE_REASONING_EFFORT,
            prompt=simple_prompt,
        )
        if simple is None:
            return NormalizationOutcome(None, simple_errors, simple_attempts, simple_cached)

        locked = dict(document.structured_values.get("locked", {}))
        semantic_prompt = json.dumps(
            {
                "document": document.readable_text,
                "source_language": document.source_language,
                "locked_values": locked,
                "simple_stage": simple.model_dump(mode="json", exclude={"provenance"}),
                "allowed_inferences": sorted(policy.inferable_fields),
                "primary_kind_rule": KIND_RULES,
                "audience_rule": AUDIENCE_RULES,
                "age_group_rule": AGE_GROUP_RULES,
                "instruction": (
                    "Create faithful canonical English copy. Description may contain only safe, "
                    "minimal HTML. Do not create a summary field and never add a Summary or "
                    "Executive Summary section to the description. Start the description directly "
                    "with useful source content. Never alter locked facts. Every semantic value "
                    "needs verifiable "
                    "provenance with stage SEMANTIC. Evidence quotes must be exact contiguous "
                    "substrings copied from document in the original source language; never use "
                    "the English translation or a paraphrase as evidence. Do not infer a field "
                    "outside allowed_inferences. Set funding_type only when kind is FUNDING; if "
                    "the opportunity is primarily a grant or scholarship, classify it as FUNDING, "
                    "otherwise set funding_type to null. Use IN_PERSON or HYBRID only when the "
                    "output contains a supported physical country, venue, city, or address; when "
                    "physical participation is not evidenced, use ONLINE or UNSPECIFIED as the "
                    "document supports."
                ),
            },
            ensure_ascii=False,
        )
        semantic, semantic_errors, semantic_attempts, semantic_cached = self._run_stage(
            document=document,
            source_record=source_record,
            policy=policy,
            stage=NormalizationStage.SEMANTIC,
            output_model=SemanticFields,
            model=settings.NORMALIZATION_SEMANTIC_MODEL,
            reasoning_effort=settings.NORMALIZATION_SEMANTIC_REASONING_EFFORT,
            prompt=semantic_prompt,
            simple=simple,
        )
        attempts = simple_attempts + semantic_attempts
        cached = simple_cached + semantic_cached
        if semantic is None:
            return NormalizationOutcome(None, semantic_errors, attempts, cached)
        values = {
            **document.structured_values.get("defaults", {}),
            **locked,
            **simple.model_dump(mode="python", exclude={"provenance"}),
            **semantic.model_dump(mode="python", exclude={"provenance"}, exclude_none=True),
            "external_id": document.external_id,
            "source_entity_id": document.source_entity_id,
            "language": "en",
            "source_url": document.source_url,
            "source_updated_at": document.source_updated_at,
            "raw_payload": document.raw_payload,
        }
        envelope, errors = _build_envelope(
            document,
            values,
            [*_hard_provenance(locked), *simple.provenance, *semantic.provenance],
            locked,
        )
        return NormalizationOutcome(envelope, errors, attempts, cached)

    def _normalize_generic(self, document, source_record):
        policy = SourceNormalizationPolicy(
            key="generic",
            version=document.policy_version,
            trust_priority=0,
            inferable_fields=frozenset(OpportunityCandidate.model_fields),
        )
        prompt = json.dumps(
            {
                "document": document.readable_text,
                "source_language": document.source_language,
                "source_url": str(document.source_url),
                "allowed_urls": [str(url) for url in document.allowed_urls],
                "primary_kind_rule": KIND_RULES,
                "audience_rule": AUDIENCE_RULES,
                "age_group_rule": AGE_GROUP_RULES,
                "instruction": (
                    "Fill every field for exactly this one opportunity in canonical English. "
                    "Do not create a summary field and never add a Summary or Executive Summary "
                    "section to the description. Start the description directly with source "
                    "content. "
                    "Never invent dates, links, eligibility, or locations. Null/empty is "
                    "preferable to unsupported content. Every value needs verified provenance "
                    "with stage GENERIC. Evidence quotes must be exact contiguous substrings "
                    "copied from document in the original source language; never translate or "
                    "paraphrase evidence. Set funding_type only when kind is FUNDING. Use "
                    "IN_PERSON or HYBRID only with a supported physical location."
                ),
            },
            ensure_ascii=False,
        )
        output, errors, attempts, cached = self._run_stage(
            document=document,
            source_record=source_record,
            policy=policy,
            stage=NormalizationStage.GENERIC,
            output_model=GenericFields,
            model=settings.NORMALIZATION_GENERIC_MODEL,
            reasoning_effort=settings.NORMALIZATION_GENERIC_REASONING_EFFORT,
            prompt=prompt,
        )
        if output is None:
            return NormalizationOutcome(None, errors, attempts, cached)
        values = {
            **output.model_dump(mode="python", exclude={"provenance"}),
            "external_id": document.external_id,
            "source_entity_id": document.source_entity_id,
            "language": "en",
            "source_url": document.source_url,
            "source_updated_at": document.source_updated_at,
            "raw_payload": document.raw_payload,
        }
        envelope, final_errors = _build_envelope(document, values, output.provenance, {})
        return NormalizationOutcome(envelope, final_errors, attempts, cached)

    def _run_stage(
        self,
        *,
        document,
        source_record,
        policy,
        stage,
        output_model,
        model,
        reasoning_effort,
        prompt,
        simple=None,
    ):
        input_hash = _input_hash(document, policy.version, stage, model)
        cached = None
        if not self.bypass_cache:
            cached = NormalizationAttempt.objects.filter(
                stage=stage,
                input_hash=input_hash,
                policy_version=policy.version,
                prompt_version=PROMPT_VERSION,
                configured_model=model,
                status=NormalizationAttemptStatus.SUCCEEDED,
            ).first()
        if cached:
            try:
                return output_model.model_validate(cached.output), [], 0, 1
            except ValidationError:
                pass
        previous: dict[str, Any] | None = None
        failures: list[ValidationFailure] = []
        for attempt_number in range(1, self.max_attempts + 1):
            if self.provider is None:
                failure = ValidationFailure(
                    field="provider",
                    code="provider_unavailable",
                    message="No normalization provider is configured",
                )
                self._save_attempt(
                    source_record,
                    stage,
                    attempt_number,
                    input_hash,
                    policy.version,
                    model,
                    NormalizationAttemptStatus.FAILED,
                    {},
                    [failure],
                )
                return None, [failure], attempt_number, 0
            repair_context = ""
            if failures:
                repair_context = "\nCORRECT THE COMPLETE PREVIOUS OUTPUT:\n" + json.dumps(
                    {
                        "previous_output": previous,
                        "validation_failures": [
                            error.model_dump(mode="json") for error in failures
                        ],
                        "correction_requirements": _repair_requirements(failures),
                    },
                    ensure_ascii=False,
                )
            try:
                response = self.provider.generate_structured(
                    model=model,
                    system_prompt=(
                        "You normalize civic opportunities under a strict reviewed schema. "
                        "Return only schema-conforming, evidence-backed data."
                    ),
                    user_prompt=prompt + repair_context,
                    output_model=output_model,
                    schema_name=f"civileu_{stage.lower()}_v3",
                    reasoning_effort=reasoning_effort,
                )
                output = response.output
                previous = output.model_dump(mode="json")
                failures = _validate_stage(document, output, stage, policy, simple)
                status = (
                    NormalizationAttemptStatus.INVALID
                    if failures
                    else NormalizationAttemptStatus.SUCCEEDED
                )
                self._save_attempt(
                    source_record,
                    stage,
                    attempt_number,
                    input_hash,
                    policy.version,
                    model,
                    status,
                    previous,
                    failures,
                    response=response,
                )
                if not failures:
                    return output, [], attempt_number, 0
            except (LLMProviderError, TypeError, ValidationError, ValueError) as exc:
                failures = [
                    ValidationFailure(
                        field="provider",
                        code="provider_error",
                        message=str(exc)[:1000],
                    )
                ]
                self._save_attempt(
                    source_record,
                    stage,
                    attempt_number,
                    input_hash,
                    policy.version,
                    model,
                    NormalizationAttemptStatus.FAILED,
                    previous or {},
                    failures,
                )
        return None, failures, self.max_attempts, 0

    def _save_attempt(
        self,
        source_record,
        stage,
        attempt_number,
        input_hash,
        policy_version,
        model,
        status,
        output,
        errors,
        response=None,
    ):
        if source_record is None:
            return
        NormalizationAttempt.objects.create(
            source_record=source_record,
            stage=stage,
            input_hash=input_hash,
            attempt_number=attempt_number,
            policy_version=policy_version,
            prompt_version=PROMPT_VERSION,
            provider_key=getattr(
                response, "provider_key", getattr(self.provider, "key", "")
            ),
            configured_model=model,
            returned_model=getattr(response, "model", ""),
            provider_response_id=getattr(response, "response_id", ""),
            status=status,
            output=output,
            validation_errors=[error.model_dump(mode="json") for error in errors],
            input_tokens=getattr(getattr(response, "usage", None), "input_tokens", 0),
            output_tokens=getattr(getattr(response, "usage", None), "output_tokens", 0),
        )


def _input_hash(document, policy_version, stage, model):
    value = "\x1f".join(
        [document.document_hash, policy_version, PROMPT_VERSION, str(stage), model]
    )
    return hashlib.sha256(value.encode()).hexdigest()


def _repair_requirements(failures):
    codes = {failure.code for failure in failures}
    requirements = [
        "Return the complete corrected output, preserving fields that did not fail validation."
    ]
    if codes & {
        "evidence_quote_not_found",
        "missing_evidence",
        "missing_evidence_location",
        "text_evidence_requires_quote",
        "evidence_path_not_found",
    }:
        requirements.append(
            "For every evidence failure, replace or add provenance using an exact contiguous "
            "quote copied verbatim from the original-language document, or a populated full "
            "SourceDocument path; never use an English translation or paraphrase as evidence."
        )
    if codes & {"incompatible_funding_type", "value_error"}:
        requirements.append(
            "Set funding_type to null unless kind is FUNDING; if financial support is the "
            "opportunity's primary purpose, set kind to FUNDING."
        )
    if codes & {"physical_location_missing", "online_location_conflict"}:
        requirements.append(
            "Make participation_mode consistent with evidenced location fields: IN_PERSON or "
            "HYBRID requires a supported country, venue, city, or address, while ONLINE must not "
            "contain a physical location. Use UNSPECIFIED when the document is inconclusive."
        )
    return requirements


def _hard_provenance(locked):
    return [
        FieldProvenance(
            field=field,
            origin=FieldOrigin.EXPLICIT,
            confidence=1,
            source_path=f"structured_values.locked.{field}",
            evidence_quote=None,
            stage=ProducingStage.HARD_MAPPING,
        )
        for field in locked
    ]


def _validate_stage(document, output, stage, policy, simple=None):
    failures: list[ValidationFailure] = []
    values = output.model_dump(mode="python", exclude={"provenance"})
    provenance_by_field = {item.field: item for item in output.provenance}
    expected_stage = ProducingStage(stage)
    for field, value in values.items():
        if value is None or value == "" or value == []:
            continue
        evidence = provenance_by_field.get(field)
        if evidence is None:
            failures.append(
                ValidationFailure(
                    field=field,
                    code="missing_evidence",
                    message="Every populated model field requires provenance",
                    rejected_value=value,
                )
            )
            continue
        if evidence.stage != expected_stage:
            failures.append(
                ValidationFailure(
                    field=field,
                    code="wrong_producing_stage",
                    message=f"Provenance stage must be {expected_stage}",
                    rejected_value=evidence.stage,
                )
            )
        failures.extend(_verify_evidence(document, evidence))
        if evidence.origin == FieldOrigin.INFERRED and field not in policy.inferable_fields:
            failures.append(
                ValidationFailure(
                    field=field,
                    code="inference_not_permitted",
                    message="This source policy does not permit inference for the field",
                    rejected_value=value,
                )
            )
        canonical_text_fields = {
            "title",
            "organizer_name",
            "venue_name",
            "city",
            "address",
            "description",
            "eligibility_summary",
        }
        if (
            not document.source_language.lower().startswith("en")
            and field in canonical_text_fields
            and evidence.origin != FieldOrigin.TRANSLATED
        ):
            failures.append(
                ValidationFailure(
                    field=field,
                    code="translation_provenance_required",
                    message="Canonical text from a non-English document must be marked translated",
                    rejected_value=evidence.origin,
                )
            )
        if isinstance(value, str) and field != "description":
            if " ".join(value.split()) != value:
                failures.append(
                    ValidationFailure(
                        field=field,
                        code="non_normalized_whitespace",
                        message="Text must use normalized whitespace",
                        rejected_value=value,
                    )
                )
        if field in {"starts_at", "ends_at", "application_deadline_at"} and value:
            if not evidence.evidence_quote:
                failures.append(
                    ValidationFailure(
                        field=field,
                        code="temporal_evidence_requires_quote",
                        message="A prose-derived date requires a verifiable evidence quote",
                        rejected_value=value,
                    )
                )
    if hasattr(output, "description") and sanitize_html(output.description) != output.description:
        failures.append(
            ValidationFailure(
                field="description",
                code="unsafe_html",
                message="Description contains HTML outside the safe allowlist",
                rejected_value=output.description,
            )
        )
    if hasattr(output, "description") and SUMMARY_SECTION_RE.search(output.description):
        failures.append(
            ValidationFailure(
                field="description",
                code="summary_section_forbidden",
                message="Description must not contain a Summary or Executive Summary section",
                rejected_value=output.description,
            )
        )
    if hasattr(output, "country_code") and output.country_code:
        if output.country_code.upper() not in ISO_COUNTRY_CODES:
            failures.append(
                ValidationFailure(
                    field="country_code",
                    code="invalid_country",
                    message="Country code is not ISO 3166-1 alpha-2",
                    rejected_value=output.country_code,
                )
            )
    if isinstance(output, SemanticFields):
        if output.funding_type and output.kind != OpportunityKind.FUNDING:
            failures.append(
                ValidationFailure(
                    field="funding_type",
                    code="incompatible_funding_type",
                    message="funding_type requires kind FUNDING",
                    rejected_value=output.funding_type,
                )
            )
        if (
            output.minimum_age is not None
            and output.maximum_age is not None
            and output.minimum_age > output.maximum_age
        ):
            failures.append(
                ValidationFailure(
                    field="minimum_age",
                    code="invalid_age_range",
                    message="minimum_age cannot exceed maximum_age",
                    rejected_value=output.minimum_age,
                )
            )
        if AudienceTag.UNSPECIFIED in output.audience_tags and len(output.audience_tags) != 1:
            failures.append(
                ValidationFailure(
                    field="audience_tags",
                    code="ambiguous_unspecified_audience",
                    message="UNSPECIFIED must be the only audience tag",
                    rejected_value=output.audience_tags,
                )
            )
        if any(
            group in output.age_groups
            for group in (AgeGroup.UNSPECIFIED, AgeGroup.ALL_AGES)
        ) and len(output.age_groups) != 1:
            failures.append(
                ValidationFailure(
                    field="age_groups",
                    code="ambiguous_age_group",
                    message="UNSPECIFIED and ALL_AGES must each be used alone",
                    rejected_value=output.age_groups,
                )
            )
        if output.minimum_age is not None or output.maximum_age is not None:
            expected = set(age_groups_for_range(output.minimum_age, output.maximum_age))
            if set(output.age_groups) != expected:
                failures.append(
                    ValidationFailure(
                        field="age_groups",
                        code="inconsistent_age_groups",
                        message=(
                            "age_groups must include every band intersecting the numeric age range"
                        ),
                        rejected_value=output.age_groups,
                    )
                )
    if stage in {NormalizationStage.SEMANTIC, NormalizationStage.GENERIC}:
        locked = dict(document.structured_values.get("locked", {}))
        candidate_values = {
            **document.structured_values.get("defaults", {}),
            **locked,
            **(
                simple.model_dump(mode="python", exclude={"provenance"})
                if simple is not None
                else {}
            ),
            **output.model_dump(mode="python", exclude={"provenance"}, exclude_none=True),
            "external_id": document.external_id,
            "source_entity_id": document.source_entity_id,
            "language": "en",
            "source_url": document.source_url,
            "source_updated_at": document.source_updated_at,
            "raw_payload": document.raw_payload,
        }
        _, candidate_failures = _build_envelope(
            document,
            candidate_values,
            output.provenance,
            locked,
        )
        failures.extend(candidate_failures)
    return failures


def _verify_evidence(document, evidence):
    failures = []
    if evidence.evidence_quote:
        haystack = " ".join(document.readable_text.split()).casefold()
        needle = " ".join(evidence.evidence_quote.split()).casefold()
        if needle not in haystack:
            failures.append(
                ValidationFailure(
                    field=evidence.field,
                    code="evidence_quote_not_found",
                    message="Evidence quote does not occur in the cleaned source document",
                    rejected_value=evidence.evidence_quote,
                )
            )
    elif evidence.source_path:
        if evidence.source_path == "readable_text":
            failures.append(
                ValidationFailure(
                    field=evidence.field,
                    code="text_evidence_requires_quote",
                    message="Readable-text evidence must identify the exact supporting quote",
                    rejected_value=evidence.source_path,
                )
            )
        elif not _path_has_value(
            document.model_dump(mode="python"), evidence.source_path
        ):
            failures.append(
                ValidationFailure(
                    field=evidence.field,
                    code="evidence_path_not_found",
                    message="Evidence source path does not exist in SourceDocument",
                    rejected_value=evidence.source_path,
                )
            )
    else:
        failures.append(
            ValidationFailure(
                field=evidence.field,
                code="missing_evidence_location",
                message="Provenance needs an evidence quote or source path",
            )
        )
    return failures


def _path_has_value(payload, path):
    current = payload
    for part in path.split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        else:
            return False
    return current not in (None, "", [], {})


def _build_envelope(document, values, provenance, locked):
    failures: list[ValidationFailure] = []
    try:
        candidate = OpportunityCandidate.model_validate(values)
    except ValidationError as exc:
        for error in exc.errors(include_url=False):
            failures.append(
                ValidationFailure(
                    field=".".join(str(part) for part in error["loc"]),
                    code=str(error["type"]),
                    message=str(error["msg"]),
                    rejected_value=error.get("input"),
                )
            )
        return None, failures
    for field, locked_value in locked.items():
        actual = candidate.model_dump(mode="json").get(field)
        if actual != locked_value:
            failures.append(
                ValidationFailure(
                    field=field,
                    code="locked_field_modified",
                    message="A hard-mapped field was modified",
                    rejected_value=actual,
                )
            )
    allowed = {canonical_url(url) for url in document.allowed_urls}
    for field in ("source_url", "action_url", "image_url"):
        value = getattr(candidate, field)
        if value and canonical_url(value) not in allowed:
            failures.append(
                ValidationFailure(
                    field=field,
                    code="url_not_discovered",
                    message="URL was not present in the SourceDocument allowlist",
                    rejected_value=str(value),
                )
            )
    failures.extend(validate_candidate_content(candidate))
    if failures:
        return None, failures
    return NormalizationEnvelope(candidate=candidate, provenance=provenance), []
