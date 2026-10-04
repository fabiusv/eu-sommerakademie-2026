import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { OPPORTUNITY_KINDS } from "./types";

// Belt-and-braces alongside the compile-time check in types.ts (the `satisfies` +
// exhaustive-Record pair, only caught by `npx tsc --noEmit`): this test parses the actual
// openapi.snapshot.json committed alongside schema.gen.ts and asserts OPPORTUNITY_KINDS is
// exactly the live backend's `kind` enum. A CI run that only runs `vitest` (not `tsc`) still
// catches drift, and the failure message here names the actual missing/extra values instead of
// a generic TS2322.
describe("Kind filter — schema drift contract", () => {
  it("matches the OpportunityKind enum in openapi.snapshot.json exactly", () => {
    const snapshotPath = join(__dirname, "openapi.snapshot.json");
    const snapshot = JSON.parse(readFileSync(snapshotPath, "utf-8"));

    const createSchema = snapshot.components?.schemas?.OpportunityCreateIn;
    const kindRef: string | undefined = createSchema?.properties?.kind?.["$ref"];
    expect(kindRef, "OpportunityCreateIn.kind should be a $ref to the OpportunityKind enum").toBeTruthy();

    const enumName = kindRef!.split("/").pop()!;
    const enumSchema = snapshot.components?.schemas?.[enumName];
    const liveKinds: string[] = enumSchema?.enum ?? [];

    expect(liveKinds.length, "live OpportunityKind enum should be non-empty").toBeGreaterThan(0);
    expect(new Set(OPPORTUNITY_KINDS)).toEqual(new Set(liveKinds));
  });
});
