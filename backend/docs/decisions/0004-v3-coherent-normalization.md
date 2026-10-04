# ADR 0004: V3 coherent normalization pipeline

- **Status:** Accepted
- **Date:** 2026-09-08

## Decision

Separate source-owned `SourceRecord` data from stable canonical English
`Opportunity` data. Readers emit one provenance-preserving `SourceDocument` per
segmented opportunity. Reviewed source policies hard-map and lock unambiguous
facts, use GPT-5.4 nano for simple English normalization, and GPT-5.6 Terra for
document-level semantic interpretation. The generic path uses Terra for all
non-system fields.

All generated fields carry origin, confidence, evidence, and producing stage.
Deterministic validators reject unsupported URLs, unsafe or incoherent data,
and locked-field changes. The owning stage receives at most two corrective
attempts after its initial response. Calls and accepted cache entries are
versioned by content, policy, prompt, stage, and configured model.

The canonical taxonomy uses eight broad primary kinds, multi-value formats,
and a nullable funding subtype. Canonical summaries are not generated or stored;
descriptions may not recreate them as Summary or Executive Summary sections.
Audience is a reviewed exhaustive enum with `OTHER` and `UNSPECIFIED` fallbacks.
Age is represented by exhaustive filter bands plus optional exact minimum and
maximum ages. Same-source translations and cross-source duplicates link to one
public opportunity and expose all active attributions.

## Consequences

- Original text/language stays internal; public copy is English.
- A normalization rejection does not fail a complete fetch or replace known-
  good public content.
- No fallback placeholder is published when evidence or the provider is absent.
- Source records withdraw after three complete misses; public IDs survive
  primary-source replacement.
- V3 requires a fresh database and adds no task broker or discovery crawler.
