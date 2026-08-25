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

// `OpportunityOut.kind` / `.participation_mode` / `.action_kind` / `.status`
// are typed as plain `string` in the OpenAPI schema (Django Ninja doesn't
// enforce the enum at the wire-type level), but the concrete value sets are
// documented in the backend's ARCHITECTURE.md §7.1. Treat these as a
// presentation-layer allowlist for labeling/filtering — always fall back
// gracefully for a value that isn't in the list, never assume completeness.
export const OPPORTUNITY_KINDS = [
  "DIALOGUE",
  "DEBATE",
  "TALK",
  "WORKSHOP",
  "TRAINING",
  "MEETUP",
  "CONFERENCE",
  "INFO_SESSION",
  "CULTURAL_EVENT",
  "COMPETITION",
  "CEREMONY",
  "RECRUITMENT",
  "PROGRAMME",
  "VOLUNTEERING",
  "SCHOLARSHIP",
  "GRANT",
  "EXCHANGE",
  "OTHER",
] as const;
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number];

export const PARTICIPATION_MODES = ["IN_PERSON", "ONLINE", "HYBRID", "UNSPECIFIED"] as const;
export type ParticipationMode = (typeof PARTICIPATION_MODES)[number];

export const ACTION_KINDS = ["REGISTER", "APPLY", "SIGN", "RESPOND", "JOIN", "LEARN_MORE"] as const;
export type ActionKind = (typeof ACTION_KINDS)[number];

export const OPPORTUNITY_STATUSES = ["PUBLISHED", "WITHDRAWN"] as const;
export type OpportunityStatus = (typeof OPPORTUNITY_STATUSES)[number];
