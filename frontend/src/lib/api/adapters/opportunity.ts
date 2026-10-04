// Adapter boundary: BackendOpportunityDTO -> OpportunityViewModel.
//
// Everything here formats/labels fields the backend actually returns. It
// must never invent business data the backend doesn't provide (price,
// accessibility, topic categories, popularity, "featured" status — none of
// these exist on the real model; see docs/backend-integration.md §18). If a
// field can be missing, the view model says so explicitly rather than
// silently defaulting to something that looks like real data.
//
// No `server-only` import here on purpose: this is pure formatting logic,
// safe to run in Server Components, Route Handlers, and the browser alike
// (the "Load more" client-side fetch reuses it against BFF proxy responses).

import { formatLocation } from "@/lib/location";
import type { OpportunityDTO } from "../types";

export type OpportunityViewModel = {
  id: number;
  title: string;
  status: string;
  /** Raw backend value, e.g. "EVENT". Always present, may be unrecognized. */
  kind: string;
  kindLabel: string;
  participationMode: string;
  participationModeLabel: string;
  language: string;
  languageLabel: string;
  /** `organizer_name` verbatim — null when the source has no organizer field. Caller decides the fallback. */
  organizerName: string | null;
  /** Structured geographic fields preserved directly from the backend DTO. */
  city: string | null;
  country: string | null;
  latitude: number | null;
  longitude: number | null;
  /** Exact backend coordinates, a city-centroid candidate, or no geographic position. */
  positionPrecision: "exact" | "city" | null;
  /** Derived from the structured fields above plus participation mode. */
  locationLabel: string;
  /** Human label built from starts_at/ends_at/application_deadline_at; never empty. */
  whenLabel: string;
  startsAt: string | null;
  endsAt: string | null;
  applicationDeadlineAt: string | null;
  actionKind: string;
  actionLabel: string;
  actionUrl: string;
  sourceUrl: string;
  imageUrl: string | null;
  /** summary if non-empty, else a stripped/truncated slice of description. Card-friendly, never raw HTML. */
  summaryText: string;
  /** Full sanitized-for-display description (HTML stripped), for the detail page. */
  descriptionText: string;
  /** Null when the backend record has no active attribution (`attributions` can legitimately be empty). */
  attributionLabel: string | null;
  attributionUrl: string | null;
};

export type OpportunityListViewModel = {
  items: OpportunityViewModel[];
  count: number;
  limit: number;
  offset: number;
};

// Kept in sync with the real V3 `kind` enum (see OPPORTUNITY_KINDS in
// ../types.ts) — `humanize()` below falls back gracefully for anything not
// listed, so this only needs to cover values the backend actually sends.
const KIND_LABELS: Record<string, string> = {
  EVENT: "Event",
  PROGRAMME: "Programme",
  FUNDING: "Funding",
  VOLUNTEERING: "Volunteering",
  RECRUITMENT: "Recruitment",
  EXCHANGE: "Exchange",
  COMPETITION: "Competition",
  OTHER: "Other",
};

const PARTICIPATION_MODE_LABELS: Record<string, string> = {
  IN_PERSON: "In person",
  ONLINE: "Online",
  HYBRID: "Online + in person",
  UNSPECIFIED: "Format not specified",
};

const ACTION_LABELS: Record<string, string> = {
  REGISTER: "Register",
  APPLY: "Apply",
  SIGN: "Sign",
  RESPOND: "Respond",
  JOIN: "Join",
  LEARN_MORE: "Learn more",
};

function humanize(raw: string, dictionary: Record<string, string>): string {
  if (dictionary[raw]) return dictionary[raw];
  if (!raw) return "Unspecified";
  return raw
    .toLowerCase()
    .replace(/_/g, " ")
    .replace(/^./, (char) => char.toUpperCase());
}

function languageLabel(code: string): string {
  if (!code) return "Unspecified";
  try {
    const label = new Intl.DisplayNames(["en"], { type: "language" }).of(code);
    return label ? label.charAt(0).toUpperCase() + label.slice(1) : code;
  } catch {
    return code;
  }
}

/**
 * The backend sanitizes script/style out of `description` before storage
 * but still types it as a plain string that may contain markup (ARCHITECTURE.md
 * §8.3: "Remove script/style content and sanitize HTML before persistence").
 * Rather than trust that guarantee for `dangerouslySetInnerHTML`, strip tags
 * and decode the handful of entities real records have been observed to
 * contain (e.g. `&nbsp;`) so the UI only ever renders plain text.
 */
export function stripHtml(html: string): string {
  if (!html) return "";
  const withoutTags = html.replace(/<[^>]*>/g, " ");
  const decoded = withoutTags
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/gi, "'")
    .replace(/&apos;/gi, "'");
  return decoded.replace(/\s+/g, " ").trim();
}

function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return `${text.slice(0, maxLength - 1).trimEnd()}…`;
}

function locationLabel(dto: OpportunityDTO): string {
  // V3 split the old single `address` field into `venue_name` (building/site name) and
  // `address` (street detail) - combine both when present rather than reading only one, or a
  // record with a venue name but no street address (or vice versa) would silently lose it.
  const venue = [dto.venue_name, dto.address]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(", ");
  return formatLocation({
    venue: venue || null,
    city: dto.city,
    countryCode: dto.country_code,
    participationMode: dto.participation_mode,
  });
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function whenLabel(dto: OpportunityDTO): string {
  if (dto.starts_at) {
    const start = formatDate(dto.starts_at);
    if (dto.ends_at && dto.ends_at.slice(0, 10) !== dto.starts_at.slice(0, 10)) {
      return `${start} – ${formatDate(dto.ends_at)}`;
    }
    return start;
  }
  if (dto.application_deadline_at) {
    return `Apply by ${formatDate(dto.application_deadline_at)}`;
  }
  return "Date to be announced";
}

export function toOpportunityViewModel(dto: OpportunityDTO): OpportunityViewModel {
  const descriptionText = stripHtml(dto.description);
  // The backend's V3 normalization pipeline (civil_eu_backend ADR 0004)
  // dropped `summary` entirely — canonical summaries are not generated or
  // stored, so there's no `dto.summary` to read. Always derive the card
  // summary from `description`.
  const summaryText = truncate(descriptionText, 160);

  return {
    id: dto.id,
    title: dto.title,
    status: dto.status,
    kind: dto.kind,
    kindLabel: humanize(dto.kind, KIND_LABELS),
    participationMode: dto.participation_mode,
    participationModeLabel: humanize(dto.participation_mode, PARTICIPATION_MODE_LABELS),
    language: dto.language,
    languageLabel: languageLabel(dto.language),
    organizerName: dto.organizer_name,
    city: dto.city,
    country: dto.country_code,
    latitude: dto.location?.latitude ?? null,
    longitude: dto.location?.longitude ?? null,
    positionPrecision: dto.location !== null ? "exact" : dto.city?.trim() ? "city" : null,
    locationLabel: locationLabel(dto),
    whenLabel: whenLabel(dto),
    startsAt: dto.starts_at,
    endsAt: dto.ends_at,
    applicationDeadlineAt: dto.application_deadline_at,
    actionKind: dto.action_kind,
    actionLabel: humanize(dto.action_kind, ACTION_LABELS),
    actionUrl: dto.action_url,
    sourceUrl: dto.source_url,
    imageUrl: dto.image_url,
    summaryText,
    descriptionText,
    attributionLabel: dto.attributions[0]?.name ?? null,
    attributionUrl: dto.attributions[0]?.url ?? null,
  };
}

export function toOpportunityListViewModel(page: {
  items: OpportunityDTO[];
  count: number;
  limit: number;
  offset: number;
}): OpportunityListViewModel {
  return {
    items: page.items.map(toOpportunityViewModel),
    count: page.count,
    limit: page.limit,
    offset: page.offset,
  };
}
