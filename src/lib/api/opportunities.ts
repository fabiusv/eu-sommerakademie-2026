import "server-only";

import { apiFetch } from "./client";
import { ApiError } from "./errors";
import { collectAllOffsetPages } from "./pagination";
import type { OpportunityDTO, OpportunityListQuery, OpportunityPageDTO } from "./types";

const CATALOG_PAGE_SIZE = 50;
const MAX_CATALOG_PAGES = 1_000;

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
 * Loads a complete opportunity catalog through the backend's documented
 * limit/offset contract. A hard page-count ceiling and strict progress checks
 * turn a stalled or inconsistent backend response into an error instead of an
 * infinite loop or a silently partial catalog.
 */
export async function getAllOpportunities(
  query: Omit<OpportunityListQuery, "limit" | "offset"> = {},
  options?: { signal?: AbortSignal }
): Promise<OpportunityDTO[]> {
  return collectAllOffsetPages({
    pageSize: CATALOG_PAGE_SIZE,
    maxPages: MAX_CATALOG_PAGES,
    itemKey: (opportunity) => opportunity.id,
    fetchPage: ({ limit, offset }) =>
      getOpportunities({ ...query, limit, offset }, { signal: options?.signal }),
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
