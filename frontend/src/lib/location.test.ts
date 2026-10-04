import { describe, expect, it } from "vitest";
import { formatLocation, countryDisplayName } from "./location";

describe("formatLocation", () => {
  it("formats city + country code", () => {
    expect(formatLocation({ city: "Budapest", countryCode: "HU" })).toBe("Budapest, Hungary");
    expect(formatLocation({ city: "Dublin", countryCode: "IE" })).toBe("Dublin, Ireland");
  });

  it("formats country-only as the full country name", () => {
    expect(formatLocation({ countryCode: "IS" })).toBe("Iceland");
  });

  it("prefers a full venue/address over city+country when present", () => {
    expect(
      formatLocation({
        venue: "Rue de la Loi 175, 1048 Brussels",
        city: "Brussels",
        countryCode: "BE",
      })
    ).toBe("Rue de la Loi 175, 1048 Brussels");
  });

  it("returns 'Online' for an online event with no location fields", () => {
    expect(formatLocation({ participationMode: "ONLINE" })).toBe("Online");
  });

  it("returns 'Online + in person' for a hybrid event with no location fields", () => {
    expect(formatLocation({ participationMode: "HYBRID" })).toBe("Online + in person");
  });

  it("falls back to 'Location to be announced' when nothing is known", () => {
    expect(formatLocation({})).toBe("Location to be announced");
    expect(formatLocation({ participationMode: "UNSPECIFIED" })).toBe("Location to be announced");
  });

  it("treats blank/whitespace-only strings as absent", () => {
    expect(formatLocation({ venue: "   ", city: "  ", countryCode: "" })).toBe("Location to be announced");
  });

  it("falls back to the raw code when Intl throws on a malformed region subtag", () => {
    // A well-formed-but-unassigned code like "ZZ" resolves to "Unknown Region" without
    // throwing; only a genuinely malformed subtag (wrong length) hits the catch fallback.
    expect(countryDisplayName("X")).toBe("X");
  });
});
