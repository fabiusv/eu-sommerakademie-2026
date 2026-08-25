// Discovery-page filter vocabulary and the mapping between:
//   URL search params <-> OpportunityFilterState <-> OpportunityListQuery
//
// Every option here maps to a real, documented `/v1/opportunities` query
// parameter (docs/backend-integration.md §10; verified against the live
// OpenAPI schema in schema.gen.ts). There is deliberately no "category",
// "format", "free", "accessible", "popular", or "featured" filter — the
// backend has no such fields (docs/backend-integration.md §18) and showing
// a filter that can't actually change the result set would be misleading.
//
// No `server-only` here: this runs in both the Server Component that does
// the initial fetch and the client filter UI that builds the next URL.

import { OPPORTUNITY_KINDS, type OpportunityListQuery } from "./types";

export type Option<T extends string> = { id: T; label: string };

// ---------- When (maps to starts_after/starts_before) ----------

export type WhenFilterId = "any" | "today" | "tomorrow" | "week" | "weekend" | "month";

export const WHEN_FILTER_OPTIONS: Option<WhenFilterId>[] = [
  { id: "any", label: "Any date" },
  { id: "today", label: "Today" },
  { id: "tomorrow", label: "Tomorrow" },
  { id: "week", label: "This week" },
  { id: "weekend", label: "This weekend" },
  { id: "month", label: "This month" },
];

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function addDays(date: Date, days: number): Date {
  const d = new Date(date);
  d.setDate(d.getDate() + days);
  return d;
}

/**
 * `starts_after`/`starts_before` only match opportunities with a known
 * `starts_at` — deadline-only opportunities (e.g. scholarships) are
 * genuinely excluded when this filter is active. That's the backend's real
 * behavior, not a bug in this mapping.
 */
export function whenFilterToDateRange(
  when: WhenFilterId,
  now: Date = new Date()
): { startsAfter?: string; startsBefore?: string } {
  if (when === "any") return {};

  const today = startOfDay(now);

  if (when === "today") return { startsAfter: today.toISOString(), startsBefore: endOfDay(today).toISOString() };
  if (when === "tomorrow") {
    const tomorrow = addDays(today, 1);
    return { startsAfter: tomorrow.toISOString(), startsBefore: endOfDay(tomorrow).toISOString() };
  }

  // Mon=1..Sun=7 so week/weekend math is independent of what day `today` is.
  const isoDay = today.getDay() === 0 ? 7 : today.getDay();

  if (when === "week") {
    const endOfWeek = addDays(today, 7 - isoDay);
    return { startsAfter: today.toISOString(), startsBefore: endOfDay(endOfWeek).toISOString() };
  }

  if (when === "weekend") {
    const saturday = addDays(today, 6 - isoDay);
    const sunday = addDays(saturday, 1);
    return { startsAfter: saturday.toISOString(), startsBefore: endOfDay(sunday).toISOString() };
  }

  // month
  const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0, 23, 59, 59, 999);
  return { startsAfter: today.toISOString(), startsBefore: endOfMonth.toISOString() };
}

// ---------- Participation mode (maps to participation_mode) ----------

export type ParticipationModeFilterId = "any" | "IN_PERSON" | "ONLINE" | "HYBRID";

export const PARTICIPATION_MODE_FILTER_OPTIONS: Option<ParticipationModeFilterId>[] = [
  { id: "any", label: "Any format" },
  { id: "IN_PERSON", label: "In person" },
  { id: "ONLINE", label: "Online" },
  { id: "HYBRID", label: "Online + in person" },
];

// ---------- Kind (maps to kind) ----------

export type KindFilterId = "any" | (typeof OPPORTUNITY_KINDS)[number];

const KIND_OPTION_LABELS: Record<(typeof OPPORTUNITY_KINDS)[number], string> = {
  DIALOGUE: "Dialogue",
  DEBATE: "Debate",
  TALK: "Talk",
  WORKSHOP: "Workshop",
  TRAINING: "Training",
  MEETUP: "Meetup",
  CONFERENCE: "Conference",
  INFO_SESSION: "Info session",
  CULTURAL_EVENT: "Cultural event",
  COMPETITION: "Competition",
  CEREMONY: "Ceremony",
  RECRUITMENT: "Recruitment",
  PROGRAMME: "Programme",
  VOLUNTEERING: "Volunteering",
  SCHOLARSHIP: "Scholarship",
  GRANT: "Grant",
  EXCHANGE: "Exchange",
  OTHER: "Other",
};

export const KIND_FILTER_OPTIONS: Option<KindFilterId>[] = [
  { id: "any", label: "All kinds" },
  ...OPPORTUNITY_KINDS.map((kind) => ({ id: kind, label: KIND_OPTION_LABELS[kind] })),
];

// ---------- Language (maps to language) ----------
// A curated subset of real ISO language codes for quick-filter chips — not
// an exhaustive list (the backend accepts any language code present in the
// catalog), just the common ones worth surfacing as one-click options.

export type LanguageFilterId = "any" | string;

export const LANGUAGE_FILTER_OPTIONS: Option<LanguageFilterId>[] = [
  { id: "any", label: "Any language" },
  { id: "en", label: "English" },
  { id: "de", label: "German" },
  { id: "fr", label: "French" },
  { id: "es", label: "Spanish" },
  { id: "it", label: "Italian" },
  { id: "pl", label: "Polish" },
  { id: "pt", label: "Portuguese" },
  { id: "nl", label: "Dutch" },
];

// ---------- Combined discovery-page filter state ----------

export type OpportunityFilterState = {
  q: string;
  when: WhenFilterId;
  mode: ParticipationModeFilterId;
  kind: KindFilterId;
  lang: LanguageFilterId;
  country: string;
  city: string;
  /** Real backend semantics: this SWAPS the view to ended-only, it does not add to the default ongoing/upcoming set. */
  ended: boolean;
};

export const DEFAULT_FILTER_STATE: OpportunityFilterState = {
  q: "",
  when: "any",
  mode: "any",
  kind: "any",
  lang: "any",
  country: "",
  city: "",
  ended: false,
};

const WHEN_IDS = new Set(WHEN_FILTER_OPTIONS.map((o) => o.id));
const MODE_IDS = new Set(PARTICIPATION_MODE_FILTER_OPTIONS.map((o) => o.id));
const KIND_IDS = new Set(KIND_FILTER_OPTIONS.map((o) => o.id));

function readParam(params: URLSearchParams, key: string): string | undefined {
  const value = params.get(key);
  return value === null ? undefined : value;
}

export function parseFilterState(searchParams: URLSearchParams): OpportunityFilterState {
  const when = readParam(searchParams, "when");
  const mode = readParam(searchParams, "mode");
  const kind = readParam(searchParams, "kind");

  return {
    q: readParam(searchParams, "q") ?? DEFAULT_FILTER_STATE.q,
    when: when && WHEN_IDS.has(when as WhenFilterId) ? (when as WhenFilterId) : DEFAULT_FILTER_STATE.when,
    mode: mode && MODE_IDS.has(mode as ParticipationModeFilterId) ? (mode as ParticipationModeFilterId) : DEFAULT_FILTER_STATE.mode,
    kind: kind && KIND_IDS.has(kind as KindFilterId) ? (kind as KindFilterId) : DEFAULT_FILTER_STATE.kind,
    lang: readParam(searchParams, "lang") ?? DEFAULT_FILTER_STATE.lang,
    country: readParam(searchParams, "country") ?? DEFAULT_FILTER_STATE.country,
    city: readParam(searchParams, "city") ?? DEFAULT_FILTER_STATE.city,
    ended: readParam(searchParams, "ended") === "1",
  };
}

/** Builds a `key=value` search string carrying only the non-default fields, for router.push/replace. */
export function filterStateToSearchString(state: OpportunityFilterState): string {
  const params = new URLSearchParams();
  if (state.q) params.set("q", state.q);
  if (state.when !== "any") params.set("when", state.when);
  if (state.mode !== "any") params.set("mode", state.mode);
  if (state.kind !== "any") params.set("kind", state.kind);
  if (state.lang !== "any") params.set("lang", state.lang);
  if (state.country) params.set("country", state.country);
  if (state.city) params.set("city", state.city);
  if (state.ended) params.set("ended", "1");
  const search = params.toString();
  return search ? `?${search}` : "";
}

export function filterStateToApiQuery(
  state: OpportunityFilterState,
  page: { limit?: number; offset?: number } = {}
): OpportunityListQuery {
  const { startsAfter, startsBefore } = whenFilterToDateRange(state.when);
  return {
    query: state.q || undefined,
    kind: state.kind === "any" ? undefined : state.kind,
    participation_mode: state.mode === "any" ? undefined : state.mode,
    language: state.lang === "any" ? undefined : state.lang,
    country: state.country || undefined,
    city: state.city || undefined,
    starts_after: startsAfter,
    starts_before: startsBefore,
    temporal_status: state.ended ? "ended" : undefined,
    limit: page.limit,
    offset: page.offset,
  };
}

/** Serializes an `OpportunityListQuery` for the same-origin `/api/opportunities` BFF proxy. */
export function opportunityQueryToSearchParams(query: OpportunityListQuery): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  return params;
}
