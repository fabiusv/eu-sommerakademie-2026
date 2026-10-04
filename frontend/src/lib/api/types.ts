// Backend DTOs — a direct, typed reflection of the CivilEU API's actual
// response/request shapes. Derived from the live `/v1/openapi.json` schema
// (generated into `schema.gen.ts` by `npm run gen:api-types`), not guessed.
//
// This file must not gain fields the backend doesn't actually return. If the
// UI needs something the API doesn't provide, that belongs in a view model
// (see `adapters/opportunity.ts`), not here.

import type { components, operations } from "./schema.gen";

export type OpportunityDTO = components["schemas"]["OpportunityOut"];
export type OpportunityPageDTO = components["schemas"]["OpportunityPage"];
export type OpportunityLocationDTO = components["schemas"]["LocationOut"];
export type OpportunityAttributionDTO = components["schemas"]["AttributionOut"];

// The real query parameters accepted by `GET /v1/opportunities`, taken
// directly from the generated operation type — not hand-guessed.
export type OpportunityListQuery = NonNullable<
  operations["opportunities_api_list_opportunities"]["parameters"]["query"]
>;

// `OpportunityOut.kind` itself is typed as plain `string` in the OpenAPI
// schema (Django Ninja doesn't enforce the enum at the wire-type level), but
// the generated schema DOES carry the real closed enum as its own named
// component, `components["schemas"]["OpportunityKind"]` — eight broad
// primary kinds per civil_eu_backend ADR 0004 ("V3 coherent normalization"),
// confirmed directly against `opportunities/models.py::OpportunityKind` in
// the backend source. `OPPORTUNITY_KINDS` below is hand-listed (order/labels
// matter for the UI) rather than derived at runtime, but the two checks
// after it force the list to stay exactly in sync with the generated schema:
// `satisfies` rejects a value the schema no longer allows, and the `Record`
// rejects a schema value the list is missing. Either direction of drift
// fails `npx tsc --noEmit` right here until this list is updated — that's
// the schema-drift contract check for the Kind filter.
type OpportunityKindSchema = components["schemas"]["OpportunityKind"];

export const OPPORTUNITY_KINDS = [
  "EVENT",
  "PROGRAMME",
  "FUNDING",
  "VOLUNTEERING",
  "RECRUITMENT",
  "EXCHANGE",
  "COMPETITION",
  "OTHER",
] as const satisfies readonly OpportunityKindSchema[];
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number];

const _opportunityKindsCoverSchema: Record<OpportunityKindSchema, true> = {
  EVENT: true,
  PROGRAMME: true,
  FUNDING: true,
  VOLUNTEERING: true,
  RECRUITMENT: true,
  EXCHANGE: true,
  COMPETITION: true,
  OTHER: true,
};
void _opportunityKindsCoverSchema;

export const PARTICIPATION_MODES = ["IN_PERSON", "ONLINE", "HYBRID", "UNSPECIFIED"] as const;
export type ParticipationMode = (typeof PARTICIPATION_MODES)[number];

export const ACTION_KINDS = ["REGISTER", "APPLY", "SIGN", "RESPOND", "JOIN", "LEARN_MORE"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const OPPORTUNITY_STATUSES = ["PUBLISHED", "WITHDRAWN"] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];
