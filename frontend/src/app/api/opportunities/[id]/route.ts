import { NextResponse } from "next/server";

import { ApiError } from "@/lib/api/errors";
import { getOpportunity } from "@/lib/api/opportunities";

// Same-origin BFF proxy for `GET /v1/opportunities/{id}`. The detail page
// itself fetches server-side directly (see app/events/[id]/page.tsx); this
// route exists so any future client-side consumer has the same CORS-free
// same-origin path the list proxy provides.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return NextResponse.json({ error: "Invalid opportunity id." }, { status: 400 });
  }

  try {
    const opportunity = await getOpportunity(numericId);
    if (!opportunity) {
      return NextResponse.json({ error: "Opportunity not found." }, { status: 404 });
    }
    return NextResponse.json(opportunity);
  } catch (error) {
    if (error instanceof ApiError) {
      return NextResponse.json({ error: error.message }, { status: error.status ?? 502 });
    }
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
