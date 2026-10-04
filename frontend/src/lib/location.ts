// Single source of truth for turning structured location fields (venue/address,
// city, ISO country code, participation mode) into the one human-readable
// string shown on Event cards, the detail page, World, and Feed. Never
// fabricates city/venue data that isn't present — only chooses which already-
// known field(s) to show and how to spell the country name.

/** "HU" -> "Hungary". Falls back to the raw code if Intl can't resolve it. */
export function countryDisplayName(countryCode: string): string {
  const trimmed = countryCode.trim();
  if (!trimmed) return trimmed;
  try {
    const label = new Intl.DisplayNames(["en"], { type: "region" }).of(trimmed.toUpperCase());
    return label ?? trimmed;
  } catch {
    return trimmed;
  }
}

export function formatLocation({
  venue,
  city,
  countryCode,
  participationMode,
}: {
  /** Precise address/venue, already a complete human-readable string when present. */
  venue?: string | null;
  city?: string | null;
  countryCode?: string | null;
  participationMode?: string | null;
}): string {
  const trimmedVenue = venue?.trim();
  if (trimmedVenue) return trimmedVenue;

  const trimmedCity = city?.trim() || null;
  const trimmedCountryCode = countryCode?.trim() || null;
  const countryName = trimmedCountryCode ? countryDisplayName(trimmedCountryCode) : null;

  if (trimmedCity && countryName) return `${trimmedCity}, ${countryName}`;
  if (trimmedCity) return trimmedCity;
  if (countryName) return countryName;

  if (participationMode === "ONLINE") return "Online";
  if (participationMode === "HYBRID") return "Online + in person";

  return "Location to be announced";
}
