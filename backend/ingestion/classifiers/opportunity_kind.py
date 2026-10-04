from __future__ import annotations

import json

from django.conf import settings
from pydantic import BaseModel, ConfigDict, Field

from ingestion.classifiers.base import GenericLLMClassifier
from llm import LLMProvider, configured_llm_provider
from opportunities.models import OpportunityKind


class OpportunityKindClassificationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str
    description: str
    language: str


class OpportunityKindClassificationOutput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: OpportunityKind
    confidence: float = Field(ge=0, le=1)
    reason_codes: list[str] = Field(min_length=1, max_length=5)


class OpportunityKindClassifier(
    GenericLLMClassifier[
        OpportunityKindClassificationInput,
        OpportunityKindClassificationOutput,
    ]
):
    classifier_key = "opportunity_kind"
    classifier_version = "2"
    schema_name = "opportunity_kind_classification"
    output_model = OpportunityKindClassificationOutput

    def __init__(
        self,
        *,
        provider: LLMProvider | None = None,
        model: str | None = None,
        min_confidence: float | None = None,
    ):
        super().__init__(
            provider=provider if provider is not None else configured_llm_provider(),
            model=model or settings.OPPORTUNITY_KIND_CLASSIFIER_MODEL,
        )
        self.min_confidence = (
            settings.OPPORTUNITY_KIND_CLASSIFIER_MIN_CONFIDENCE
            if min_confidence is None
            else min_confidence
        )

    @property
    def system_prompt(self) -> str:
        definitions = {
            OpportunityKind.EVENT: "Bounded attendance at a scheduled event.",
            OpportunityKind.PROGRAMME: "Sustained structured participation.",
            OpportunityKind.FUNDING: "Primarily financial support.",
            OpportunityKind.VOLUNTEERING: "An unpaid contribution of time or work.",
            OpportunityKind.RECRUITMENT: "A defined role or membership.",
            OpportunityKind.EXCHANGE: "Mobility or reciprocity defines the opportunity.",
            OpportunityKind.COMPETITION: "An opportunity where entrants are judged or compete.",
            OpportunityKind.OTHER: "No supported kind is sufficiently evidenced.",
        }
        return (
            "Classify the single primary kind using this fixed order: judged entry, primarily "
            "financial support, unpaid contribution, defined role or membership, defining "
            "mobility or reciprocity, bounded attendance, sustained structured participation, "
            "then other. Classify what is offered, not its topic or action button. Return a "
            "calibrated confidence from 0 to 1 and short snake_case reason codes. "
            f"Definitions: {json.dumps(definitions, ensure_ascii=False)}"
        )

    def user_prompt(self, classifier_input: OpportunityKindClassificationInput) -> str:
        return json.dumps(classifier_input.model_dump(mode="json"), ensure_ascii=False)

    def fallback_output(self, reason: str) -> OpportunityKindClassificationOutput:
        return OpportunityKindClassificationOutput(
            kind=OpportunityKind.OTHER,
            confidence=0,
            reason_codes=[reason],
        )

    def normalize_output(
        self, output: OpportunityKindClassificationOutput
    ) -> OpportunityKindClassificationOutput:
        if output.confidence >= self.min_confidence:
            return output
        return OpportunityKindClassificationOutput(
            kind=OpportunityKind.OTHER,
            confidence=output.confidence,
            reason_codes=[*output.reason_codes[:4], "below_confidence_threshold"],
        )
