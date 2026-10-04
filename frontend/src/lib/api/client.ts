import "server-only";

import { ApiError } from "./errors";

// Falls back to the known production backend so local dev works without any
// setup. Override via BACKEND_API_URL (see .env.example) — e.g. to point at
// a locally running civil_eu_backend instance.
const DEFAULT_BACKEND_API_URL = "https://civileubackend-mvp.up.railway.app";

function backendOrigin(): string {
  const configured = process.env.BACKEND_API_URL?.trim();
  return (configured && configured.length > 0 ? configured : DEFAULT_BACKEND_API_URL).replace(/\/+$/, "");
}

type QueryValue = string | number | boolean | undefined | null;

export type ApiFetchOptions = {
  searchParams?: Record<string, QueryValue>;
  signal?: AbortSignal;
  /** Seconds to cache the response for (Next.js `fetch` revalidation). `false` disables caching. Defaults to 60s. */
  revalidateSeconds?: number | false;
};

function buildUrl(path: string, searchParams?: Record<string, QueryValue>): string {
  const url = new URL(path.replace(/^\/+/, ""), `${backendOrigin()}/`);
  if (searchParams) {
    for (const [key, value] of Object.entries(searchParams)) {
      if (value === undefined || value === null || value === "") continue;
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

// The backend's error body takes one of three shapes (confirmed live against
// the deployed instance — see docs/backend-integration.md §11):
//   {"detail": "Not Found"}                              (404, 401)
//   {"detail": [{"type": ..., "loc": [...], "msg": ...}]} (422 validation)
//   {"detail": "<message>"}                               (422 from a caught ValueError)
// `detail` is a string in two of those cases and a list in the third.
function extractDetailMessage(body: unknown): string | null {
  if (typeof body !== "object" || body === null || !("detail" in body)) return null;
  const detail = (body as { detail: unknown }).detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) {
    return detail
      .map((item) =>
        typeof item === "object" && item !== null && "msg" in item
          ? String((item as { msg: unknown }).msg)
          : JSON.stringify(item)
      )
      .join("; ");
  }
  return null;
}

/**
 * Server-only fetch against the CivilEU backend. Never call this from a
 * Client Component — the deployed backend does not return CORS headers for
 * browser-origin requests (docs/backend-integration.md §7), which is why
 * this whole module is marked `server-only`.
 */
export async function apiFetch<T>(path: string, options: ApiFetchOptions = {}): Promise<T> {
  const url = buildUrl(path, options.searchParams);

  let response: Response;
  try {
    response = await fetch(url, {
      signal: options.signal,
      next: options.revalidateSeconds === false ? undefined : { revalidate: options.revalidateSeconds ?? 60 },
    });
  } catch (cause) {
    throw new ApiError("Could not reach the CivilEU backend.", { kind: "network", cause });
  }

  if (!response.ok) {
    let body: unknown = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON error body - fall through to the generic message below.
    }
    throw new ApiError(extractDetailMessage(body) ?? `Backend request failed with status ${response.status}.`, {
      kind: "http",
      status: response.status,
      detail: body,
    });
  }

  try {
    return (await response.json()) as T;
  } catch (cause) {
    throw new ApiError("The backend returned a response that was not valid JSON.", {
      kind: "parse",
      status: response.status,
      cause,
    });
  }
}
