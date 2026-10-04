import { describe, expect, it } from "vitest";
import { toOpportunityViewModel } from "./opportunity";
import type { OpportunityDTO } from "../types";

// Every required field of the real OpportunityOut wire shape (schema.gen.ts), so each test
// only needs to override what it's actually exercising - not fabricated business data, just
// the minimum valid DTO the adapter is contractually allowed to receive.
function baseDto(overrides: Partial<OpportunityDTO> = {}): OpportunityDTO {
  return {
    id: 1,
    status: "PUBLISHED",
    kind: "EVENT",
    formats: [],
    funding_type: null,
    title: "Youth Climate Assembly",
    description: "<p>Join us for a day of workshops on climate policy.</p>",
    language: "en",
    organizer_name: null,
    audience_tags: [],
    age_groups: [],
    minimum_age: null,
    maximum_age: null,
    eligibility_summary: "",
    starts_at: "2026-10-01T09:00:00Z",
    starts_at_precision: "DATETIME",
    ends_at: "2026-10-01T17:00:00Z",
    application_deadline_at: null,
    application_deadline_at_precision: "UNKNOWN",
    temporal_timezone: "UTC",
    participation_mode: "IN_PERSON",
    country_code: "BE",
    venue_name: null,
    city: "Brussels",
    address: null,
    location: null,
    action_kind: "REGISTER",
    action_url: "https://example.org/register",
    source_url: "https://example.org/source",
    image_url: null,
    attributions: [],
    ...overrides,
  };
}

describe("toOpportunityViewModel — summary derivation", () => {
  // The V3 backend removed `summary` from the wire schema entirely (not just made it
  // nullable) - canonical summaries are no longer generated or stored (ADR 0004). There is no
  // `dto.summary` to be null. The equivalent regression risk today is a short/empty/markup-only
  // `description`: the adapter must still never throw and must still produce readable text.
  it("derives a non-empty summary from a short description", () => {
    const vm = toOpportunityViewModel(baseDto({ description: "Short." }));
    expect(vm.summaryText).toBe("Short.");
  });

  it("does not throw and falls back to empty text for an empty description", () => {
    expect(() => toOpportunityViewModel(baseDto({ description: "" }))).not.toThrow();
    const vm = toOpportunityViewModel(baseDto({ description: "" }));
    expect(vm.summaryText).toBe("");
    expect(vm.descriptionText).toBe("");
  });

  it("strips HTML and truncates a long description for the card summary", () => {
    const long = `<p>${"Civic engagement across Europe. ".repeat(10)}</p>`;
    const vm = toOpportunityViewModel(baseDto({ description: long }));
    expect(vm.summaryText.length).toBeLessThanOrEqual(160);
    expect(vm.summaryText).not.toContain("<p>");
    expect(vm.descriptionText).not.toContain("<p>");
  });
});

describe("toOpportunityViewModel — nullable/missing attribution", () => {
  it("produces null attribution fields when attributions is empty", () => {
    const vm = toOpportunityViewModel(baseDto({ attributions: [] }));
    expect(vm.attributionLabel).toBeNull();
    expect(vm.attributionUrl).toBeNull();
  });

  it("does not throw when attributions is empty", () => {
    expect(() => toOpportunityViewModel(baseDto({ attributions: [] }))).not.toThrow();
  });

  it("uses the first attribution when one or more are present", () => {
    const vm = toOpportunityViewModel(
      baseDto({
        attributions: [
          { source_key: "eurodesk_learning.v1", name: "Eurodesk", text: "Eurodesk", url: "https://eurodesk.eu" },
          { source_key: "eu_youth_events.v1", name: "EYP", text: "EYP", url: "https://youth.europa.eu" },
        ],
      })
    );
    expect(vm.attributionLabel).toBe("Eurodesk");
    expect(vm.attributionUrl).toBe("https://eurodesk.eu");
  });
});

describe("toOpportunityViewModel — kind label", () => {
  it.each([
    ["EVENT", "Event"],
    ["PROGRAMME", "Programme"],
    ["FUNDING", "Funding"],
    ["VOLUNTEERING", "Volunteering"],
    ["RECRUITMENT", "Recruitment"],
    ["EXCHANGE", "Exchange"],
    ["COMPETITION", "Competition"],
    ["OTHER", "Other"],
  ])("labels %s as %s", (kind, label) => {
    const vm = toOpportunityViewModel(baseDto({ kind }));
    expect(vm.kindLabel).toBe(label);
  });

  it("falls back gracefully for an unrecognized kind instead of throwing", () => {
    const vm = toOpportunityViewModel(baseDto({ kind: "SOMETHING_NEW" }));
    expect(vm.kindLabel).toBe("Something new");
  });
});

describe("toOpportunityViewModel — location", () => {
  it("combines venue_name and address when both are present", () => {
    const vm = toOpportunityViewModel(
      baseDto({ venue_name: "European Youth Centre", address: "Rue Address 12, Strasbourg" })
    );
    expect(vm.locationLabel).toBe("European Youth Centre, Rue Address 12, Strasbourg");
  });

  it("uses venue_name alone when address is absent", () => {
    const vm = toOpportunityViewModel(baseDto({ venue_name: "European Youth Centre", address: null }));
    expect(vm.locationLabel).toBe("European Youth Centre");
  });

  it("falls back to city/country when neither venue field is present", () => {
    const vm = toOpportunityViewModel(baseDto({ venue_name: null, address: null, city: "Brussels", country_code: "BE" }));
    expect(vm.locationLabel).toBe("Brussels, Belgium");
  });
});
