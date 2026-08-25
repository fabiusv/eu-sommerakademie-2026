import "server-only";

import { apiFetch } from "./client";
import { ApiError } from "./errors";
import type { OpportunityDTO, OpportunityListQuery, OpportunityPageDTO } from "./types";

/** `GET /v1/opportunities` — the public, unauthenticated catalog list. */
export async function getOpportunities(
  query: OpportunityListQuery = {},
  options?: { signal?: AbortSignal }
): Promise<OpportunityPageDTO> {
  return apiFetch<OpportunityPageDTO>("/v1/opportunities", {
    searchParams: query,
    signal: options?.signal,
  });
}

/**
 * `GET /v1/opportunities/{id}` — the public, unauthenticated detail route.
 * Returns `null` on a 404 (not found, withdrawn, or never existed) instead
 * of throwing, so callers can render a not-found state without a try/catch.
 */
export async function getOpportunity(id: number, options?: { signal?: AbortSignal }): Promise<OpportunityDTO | null> {
  try {
    return await apiFetch<OpportunityDTO>(`/v1/opportunities/${id}`, { signal: options?.signal });
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}
