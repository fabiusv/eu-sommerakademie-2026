import { NextResponse, type NextRequest } from "next/server";

import { ApiError } from "@/lib/api/errors";
import { getOpportunities } from "@/lib/api/opportunities";
import type { OpportunityListQuery } from "@/lib/api/types";

// Same-origin BFF proxy for `GET /v1/opportunities`. Exists for client-side
// calls (currently: the "Load more" pagination button) — the initial page
// render calls `getOpportunities()` directly from the Server Component
// instead of hitting this route, since that avoids an extra network hop.
//
// This is the boundary that makes the deployed backend's missing CORS
// headers a non-issue: the browser only ever talks to this same-origin
// route, never to civileubackend-mvp.up.railway.app directly.
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const numberParam = (key: string): number | undefined => {
    const raw = params.get(key);
    if (raw === null) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };

  const query: OpportunityListQuery = {
    kind: params.get("kind") ?? undefined,
    country: params.get("country") ?? undefined,
    city: params.get("city") ?? undefined,
    language: params.get("language") ?? undefined,
    participation_mode: params.get("participation_mode") ?? undefined,
    query: params.get("query") ?? undefined,
    starts_after: params.get("starts_after") ?? undefined,
    starts_before: params.get("starts_before") ?? undefined,
    ends_after: params.get("ends_after") ?? undefined,
    ends_before: params.get("ends_before") ?? undefined,
    deadline_after: params.get("deadline_after") ?? undefined,
    deadline_before: params.get("deadline_before") ?? undefined,
    temporal_status: params.get("temporal_status") ?? undefined,
    limit: numberParam("limit"),
    offset: numberParam("offset"),
  };

  try {
    const page = await getOpportunities(query);
    return NextResponse.json(page);
  } catch (error) {
    if (error instanceof ApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status ?? 502 });
    }
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
