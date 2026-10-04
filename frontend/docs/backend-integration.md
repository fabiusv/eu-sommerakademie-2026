# Backend integration audit — CivilEU backend

**Audited repository:** https://github.com/fabiusv/civil_eu_backend (cloned locally at `civil_eu_backend/`, commit reflects `MVP V2` / `civileu 0.2.0`, last updated 2026-08-17)
**Deployed instance:** https://civileubackend-mvp.up.railway.app (verified live against real endpoints on 2026-08-25)
**Status:** Milestone 1 (read-only public catalog) implemented and verified against the live backend on 2026-08-25. See §21 for what's built and what's deliberately still out of scope.

Every claim below was verified either by reading the backend source directly or by making a live HTTP request against the deployed instance. Where something is inferred rather than confirmed, it's labeled as such.

> **V3 update (2026-09-15):** the backend shipped `feat: implement MVP V3
> normalization pipeline` (ADR
> [`0004-v3-coherent-normalization`](https://github.com/fabiusv/civil_eu_backend/blob/main/docs/decisions/0004-v3-coherent-normalization.md),
> accepted 2026-09-08) and it is what's currently live on Railway. Most of
> this document (below this note) still describes the pre-V3 (`MVP V2`)
> shape and has **not** been fully re-audited. Confirmed, load-bearing
> changes, verified against the live `/v1/openapi.json` and
> `GET /v1/opportunities`:
>
> - **`summary` is gone**, not nullable — `OpportunityOut` no longer has
>   the field at all. "Canonical summaries are not generated or stored"
>   (ADR 0004). Use `description` (and, for programme-style opportunities,
>   the new `eligibility_summary`) instead.
> - **`attribution` (singular object) → `attributions` (list)**. A public
>   opportunity can now carry more than one active attribution (same-source
>   translations / cross-source duplicates all link to one public record).
>   Never assume exactly one; it can also legitimately be empty.
> - **`language` is no longer a filter parameter**, and this is
>   intentional, not a bug: "Original text/language stays internal; public
>   copy is English" (ADR 0004). `ingestion/services.py` hardcodes
>   `opportunity.language = "en"` for every public record — confirmed live,
>   all 108 catalog records are `"en"`. A `language` query param is simply
>   an unrecognized param to Django Ninja and is silently dropped (not
>   validated, not erroring) — this is what made it look like a filtering
>   bug from the frontend. Locked in by the backend's own
>   `test_openapi_exposes_v3_filters_and_removes_source_language_filter`.
> - **New filters exist**: `format`, `funding_type`, `audience`, `age_group`
>   (see updated §10 below). **`kind` is now a small, different enum**
>   ("eight broad primary kinds" per ADR 0004, e.g. `EVENT`, `FUNDING`,
>   `PROGRAMME` — not the old 18-value list this doc originally described).
>   **Update (2026-09-15, final QA closure pass):** the frontend's Kind
>   filter (`OPPORTUNITY_KINDS` in `src/lib/api/types.ts`) has now been
>   updated to the real 8-value enum, derived from and drift-checked
>   against `schema.gen.ts`'s generated `OpportunityKind` component (both a
>   compile-time exhaustiveness check and a `src/lib/api/kind-contract.test.ts`
>   vitest that parses `openapi.snapshot.json` directly). The new `format`/
>   `funding_type`/`audience`/`age_group` filters remain intentionally
>   unexposed — no existing UI promises them, and the product decision on
>   whether to add them is still open.
>
> If you're touching filtering, the DTO shape, or anything in §5/§9/§10/§18
> below, re-verify against the live `/v1/openapi.json` first — don't trust
> the pre-V3 examples as current fact.

---

## 1. Framework and language

- **Language:** Python 3.12
- **Framework:** Django 6, with [Django Ninja](https://django-ninja.dev/) for the typed HTTP API and OpenAPI schema
- **Validation:** Pydantic (via Django Ninja `Schema` classes and `pydantic-settings` for environment config)
- **Auth:** `django-allauth` (with the `headless` app) — local email/password accounts, Django server-side sessions, no JWT/bearer tokens
- **Database:** PostgreSQL with PostGIS (geo), pgvector (embeddings), pg_trgm (fuzzy text)
- **Web server:** Gunicorn (WSGI) in production/Railway; `manage.py runserver` in local dev
- **Package management:** `uv` (`uv.lock`) with a hash-pinned `requirements.lock` for reproducible installs

This is a **modular monolith**, organized as Django apps: `accounts`, `opportunities`, `ingestion`, `interactions`, `config` (project wiring), `llm` (provider-neutral LLM/embeddings interface). Confirmed via `ARCHITECTURE.md` and by listing the actual app directories.

## 2. Application entry point

- WSGI: `config/wsgi.py` → `config.wsgi:application` (this is what Gunicorn runs)
- ASGI: `config/asgi.py` (present but not what's used in production; Gunicorn is configured for WSGI)
- URL root: `config/urls.py`
- CLI entry: `manage.py`

## 3. API base path

All product (catalog/account/interaction) routes are versioned under **`/v1/`**, mounted via Django Ninja's `NinjaAPI` object in `config/api.py`. Auth routes live separately under **`/_allauth/`** (django-allauth headless, not part of the Ninja API/OpenAPI schema). Health checks are unversioned at the root (`/health/live`, `/health/ready`).

From `config/urls.py`:

```python
urlpatterns = [
    path("admin/", admin.site.urls),
    path("_allauth/", include("allauth.headless.urls")),
    path("v1/", api.urls),
    path("health/live", live, name="health-live"),
    path("health/ready", ready, name="health-ready"),
]
```

There is **no separate `/api/` prefix** — don't assume one.

## 4. Full endpoint inventory (from source + confirmed live)

| Method | Path | Auth | Purpose | Verified live |
|---|---|---|---|---|
| GET | `/v1/opportunities` | none (optional) | Paginated/filterable catalog list | ✅ 200, real data |
| GET | `/v1/opportunities/{id}` | none (optional) | Single opportunity detail | ✅ (404 format confirmed on bad id) |
| GET | `/v1/users/me/preferences` | session (required) | Get current user's preferences | ✅ 401 when unauthenticated |
| PATCH | `/v1/users/me/preferences` | session (required) | Partially update preferences | not exercised (requires auth) |
| GET | `/v1/bookmarks` | session (required) | List current user's bookmarks | not exercised (requires auth) |
| PUT | `/v1/bookmarks/{opportunity_id}` | session (required) | Save a bookmark (idempotent; 200 or 201) | not exercised |
| DELETE | `/v1/bookmarks/{opportunity_id}` | session (required) | Remove a bookmark (204) | not exercised |
| POST | `/v1/interactions` | optional session | Batch-record impressions/opens/clicks | not exercised (would create data) |
| GET | `/health/live` | none | Liveness probe | ✅ `{"status":"ok"}` |
| GET | `/health/ready` | none | Readiness probe (DB connectivity) | ✅ `{"status":"ok"}` |
| GET | `/v1/openapi.json` | none | Full OpenAPI 3.1 schema | ✅ 200, 12KB |
| GET | `/v1/docs` | none | Swagger UI | ✅ 200 (loads swagger-ui from CDN) |
| * | `/_allauth/browser/v1/...` | varies | django-allauth headless auth flows | ✅ `/auth/session` and `/config` confirmed live |
| * | `/admin/` | staff session | Django admin | not exercised (out of scope for frontend) |

Every path above was read directly out of `opportunities/api.py`, `accounts/api.py`, `interactions/api.py`, and `config/urls.py` — nothing here is guessed. There is **no generic `/v1/events` alias, no `/v1/search`, no `/v1/categories` or `/v1/filters` metadata endpoint** — filter *values* are just query parameters against `/v1/opportunities`, and the taxonomy is not independently discoverable via API (it lives in `ARCHITECTURE.md` as documentation, not in a machine-readable endpoint).

### Auth flow endpoints (django-allauth headless)

Not listed in the OpenAPI schema (allauth is mounted separately, outside Ninja). Confirmed live:

- `GET /_allauth/browser/v1/auth/session` → `401 {"status":401,"data":{"flows":[{"id":"login"},{"id":"signup"}]},"meta":{"is_authenticated":false}}` when logged out
- `GET /_allauth/browser/v1/config` → `200 {"status":200,"data":{"account":{"login_methods":["email"],"is_open_for_signup":true,"email_verification_by_code_enabled":false,"login_by_code_enabled":false,"password_reset_by_code_enabled":false,"authentication_method":"email"}}}`

The rest of the headless surface (`POST /auth/login`, `POST /auth/signup`, `DELETE /auth/session` for logout, password reset, etc.) is standard django-allauth headless "browser" client behavior — not custom to this backend. `HEADLESS_CLIENTS = ("browser",)` in settings confirms the **browser client** (cookie/session-based) is the only enabled client, i.e. this backend expects the frontend to be a same-site or CORS-trusted browser app using session cookies, not a mobile app using `X-Session-Token` headers. Full endpoint list should be pulled from allauth's own headless docs (`docs.allauth.org`) since the backend doesn't override them.

## 5. Request/response schemas

Pulled directly from `/v1/openapi.json` (live) and `opportunities/schemas.py`, `accounts/api.py`, `interactions/api.py`.

### `OpportunityOut` (the core object)

```json
{
  "id": 96,
  "status": "PUBLISHED",
  "kind": "OTHER",
  "title": "Nakręć się w działaniu - eurodeskowy konkurs filmowy",
  "summary": "",
  "description": "<sanitized HTML/plain text, can be long>",
  "language": "pl",
  "organizer_name": null,
  "starts_at": "2026-06-26T06:00:00Z",
  "ends_at": "2026-10-15T10:00:00Z",
  "application_deadline_at": null,
  "participation_mode": "UNSPECIFIED",
  "country_code": null,
  "city": null,
  "address": null,
  "location": null,
  "action_kind": "LEARN_MORE",
  "action_url": "https://youth.europa.eu/events/...",
  "source_url": "https://youth.europa.eu/events/...",
  "image_url": "https://youth.europa.eu/sites/default/files/styles/1260x630/...",
  "attribution": {
    "source_key": "eu_youth_events.v1",
    "name": "European Youth Portal",
    "text": "European Youth Portal",
    "url": "https://youth.europa.eu/events_en"
  }
}
```

This is a **live, real record** pulled from the deployed API, not a schema guess. Notes:
- `location` is `{latitude, longitude} | null` — most records in the live dataset currently have `null` location (ungeocoded or online/no address), so don't assume it's always populated.
- Timestamps are RFC 3339 with explicit `Z` (UTC), as documented.
- `kind` enum (flat, no separate "event/programme" split): `DIALOGUE, DEBATE, TALK, WORKSHOP, TRAINING, MEETUP, CONFERENCE, INFO_SESSION, CULTURAL_EVENT, COMPETITION, CEREMONY, RECRUITMENT, PROGRAMME, VOLUNTEERING, SCHOLARSHIP, GRANT, EXCHANGE, OTHER` (from `ARCHITECTURE.md`; the API itself types `kind` as a plain `string`, so this enum is not enforced client-side by the OpenAPI schema — validate defensively).
- `participation_mode` enum: `IN_PERSON, ONLINE, HYBRID, UNSPECIFIED`
- `action_kind` enum: `REGISTER, APPLY, SIGN, RESPOND, JOIN, LEARN_MORE`
- `status` enum: `PUBLISHED, WITHDRAWN` (withdrawn is excluded from public catalog/detail, but can still appear inside an authenticated user's bookmark history)
- **No price/`free` field, no `accessible` field, no topic/category tags, no "featured" flag, no popularity score, and no `created_at`/"added" timestamp in the public schema.** These are all things the current frontend mock data assumes exist (see §9).

### `OpportunityPage` (list response)

```json
{ "items": [OpportunityOut, ...], "count": 22, "limit": 2, "offset": 0 }
```

`count` is the total matching the filter (not just the page size) — confirmed live (`limit=2` still returned `count: 22`).

### `PreferencesOut` / `PreferencesPatch`

```json
// GET /v1/users/me/preferences
{
  "timezone": "UTC",
  "latitude": null,
  "longitude": null,
  "travel_radius_meters": null,
  "participation_modes": [],
  "interest_codes": []
}
```

`PATCH` body accepts any subset of the same fields (partial update, `exclude_unset` semantics server-side). Validation: `latitude ∈ [-90,90]`, `longitude ∈ [-180,180]` (must be supplied together), `travel_radius_meters ∈ [1, 500000]`, `participation_modes` restricted to the enum above, `interest_codes` max 100 items of ≤64 chars each, `timezone` must be a valid IANA zone (e.g. `Europe/Berlin`).

### `BookmarkOut` / `BookmarkPage`

```json
{ "opportunity": OpportunityOut, "created_at": "2026-08-25T12:00:00Z" }
// list:
{ "items": [BookmarkOut, ...], "count": 3 }
```

`PUT /v1/bookmarks/{id}` is idempotent: returns `200` if it already existed, `201` if newly created — both with the same body shape.

### `InteractionBatchIn` / `InteractionBatchOut`

```json
// POST /v1/interactions
{
  "events": [
    { "opportunity_id": 96, "interaction_type": "IMPRESSION", "context": {} }
  ]
}
// -> 201
{ "created": 1 }
```

`interaction_type` is restricted to `IMPRESSION | OPEN | EXTERNAL_ACTION_CLICK` at the API layer (note: `SAVE`/`UNSAVE` exist as internal interaction types but are recorded automatically by the bookmark endpoints, not submitted directly by the client). Batch is capped at 1–100 events; each event's `context` object is capped at 4096 bytes serialized. Works anonymously (`user_id` becomes `null` server-side) or authenticated.

## 6. Authentication / authorization

- **Mechanism:** Django server-side sessions via secure, `HttpOnly` cookies (`SESSION_COOKIE_SAMESITE = "Lax"`). **Not** JWT, **not** a bearer token — this rules out the typical `Authorization: Bearer <token>` pattern entirely.
- **Login/signup/logout/password reset:** handled entirely by django-allauth headless under `/_allauth/browser/v1/...`, driven by cookies, not by the Ninja API.
- **CSRF:** required on any authenticated, cookie-bearing write. The custom `OptionalSessionAuth` class (`config/security.py`) explicitly runs `check_csrf()` whenever a session cookie is present and the user is authenticated, raising `403` on failure. This means: the frontend must fetch and send a CSRF token/cookie for `POST /v1/interactions` (when authenticated), `PUT/DELETE /v1/bookmarks/...`, and `PATCH /v1/users/me/preferences` — Django's standard double-submit CSRF cookie pattern (`csrftoken` cookie + `X-CSRFToken` header), obtained via an allauth request first.
- **Two auth security schemes in the OpenAPI schema:**
  - `SessionAuth` (required) — `/v1/users/me/preferences` (GET/PATCH), `/v1/bookmarks` (GET/PUT/DELETE)
  - `OptionalSessionAuth` — `/v1/interactions` (POST) — works logged out or in
- **`/v1/opportunities` and `/v1/opportunities/{id}` require no auth at all** — public browsing.
- **No social login is implemented server-side** (Google/Apple). This is a real gap vs. the current frontend UI (see §9) — MVP V5 (not started) is where OIDC gets added, per `ARCHITECTURE.md` §6.2.

## 7. CORS configuration

From `config/settings.py`:

```python
CORS_ALLOWED_ORIGINS = ENV.cors_allowed_origins   # from CORS_ALLOWED_ORIGINS env var, CSV
CORS_ALLOW_CREDENTIALS = True
```

Uses `django-cors-headers`, allowlist-based (not wildcard), and credentials (cookies) are allowed to cross-origin requests **from an allowlisted origin only**.

**Live-tested and confirmed as a blocker:** a CORS preflight (`OPTIONS /v1/opportunities` with `Origin: http://localhost:3000`) against the deployed instance returns `200` with a `vary: origin` header but **no `Access-Control-Allow-Origin` header at all** — for both `http://localhost:3000` and an arbitrary origin. A real GET request with `Origin: http://localhost:3000` behaves the same way (no ACAO header). This means **`CORS_ALLOWED_ORIGINS` on the live Railway deployment does not currently include `localhost:3000` (or is empty)** — cookie-based authenticated requests (and possibly any cross-origin request, depending on browser enforcement) from a local Next.js dev server will be blocked by the browser today. This needs to be fixed on the backend side (a Railway environment variable), not worked around in the frontend. See §11.

## 8. Database models relevant to the frontend

(From `ARCHITECTURE.md` §7 and `opportunities/models.py` / `accounts/models.py` — internal representation; **the API schemas above already flatten/redact most of this**, but it explains *why* the API looks the way it does.)

- **`Opportunity`** — one flat model for every catalog item (no separate Event/Programme/Volunteering tables). Backed by PostGIS `location` point field, `source_id`+`external_id` uniqueness, dedup/classification metadata not exposed via API.
- **`Source`** — ingestion source config (`eu_youth_events.v1`, `eurodesk_learning.v1`), drives the `attribution` block on each opportunity.
- **`UserProfile`** — 1:1 with `User`, backs `/v1/users/me/preferences`.
- **`Bookmark`** — `(user, opportunity)` unique pair, backs `/v1/bookmarks`.
- **`Interaction`** — write-only from the frontend's perspective, backs `/v1/interactions`.
- **`ImportRun`, `ClassificationResult`** — operational/ingestion internals, not exposed to the frontend at all.

## 9. Pagination

`limit`/`offset` only (no cursor-based pagination). `limit` defaults to `20`, `offset` to `0`. Response always includes `count` (total matches), `limit`, `offset` alongside `items` — enough to compute "has more" / total pages client-side. No documented upper bound on `limit` was found in the schema (no `maximum` constraint in the OpenAPI `limit` parameter) — don't assume the server caps it; test before relying on very large page sizes.

## 10. Filtering and search

All filters are query parameters on `GET /v1/opportunities` (confirmed against both source and live OpenAPI schema):

| Param | Type | Notes |
|---|---|---|
| `kind` | string | Single value from the flat kind taxonomy |
| `country` | string | Country code (ISO, e.g. `DE`) |
| `city` | string | Exact-ish match, presumably case-insensitive (not confirmed) |
| `language` | string | Source content language, e.g. `pl`, `en` |
| `source` | string | Adapter key, e.g. `eu_youth_events.v1` |
| `action_kind` | string | `REGISTER/APPLY/SIGN/RESPOND/JOIN/LEARN_MORE` |
| `query` | string | Free-text search (implementation not inspected — likely `pg_trgm`-backed given it's an installed extension) |
| `latitude`, `longitude`, `radius` | float, float, int (meters) | Must be supplied together per README; returns geocoded in-person hits within radius **plus all online/hybrid** results |
| `participation_mode` | string | `IN_PERSON/ONLINE/HYBRID/UNSPECIFIED` |
| `starts_after`, `starts_before`, `ends_after`, `ends_before` | datetime | ISO 8601 |
| `deadline_after`, `deadline_before` | datetime | Against `application_deadline_at` |
| `temporal_status` | string | Not in a fixed enum in the schema, but semantics documented as `ONGOING/UPCOMING/ENDED` (derived, not stored); ended items are excluded by default unless explicitly requested |
| `has_date` | bool | Filters records with/without a known start/deadline |
| `limit`, `offset` | int | Pagination |

There is **no dedicated `/v1/opportunities/search` endpoint** and **no server-side "category"/topic filter** — the flat `kind` field is the only classification axis; there's nothing resembling the frontend's current `Climate/Democracy/Civic Tech/...` categories (see §12).

## 11. Error response format

Confirmed live, three distinct shapes depending on error type:

```json
// 404 — Http404 raised in a view
{"detail": "Not Found"}

// 422 — Pydantic/Ninja validation error (e.g. bad query param type)
{"detail": [{"type": "int_parsing", "loc": ["query", "limit"], "msg": "Input should be a valid integer, unable to parse string as an integer"}]}

// 401 — unauthenticated access to a protected route
{"detail": "Unauthorized"}
```

Additionally, `config/api.py` registers a custom handler that turns any uncaught `ValueError` in application code into a `422` with `{"detail": "<message>"}` (a plain string, not a list) — so `detail` can be **either a string or a list of Pydantic error objects** depending on the failure mode. The frontend's error handling needs to branch on `typeof body.detail` rather than assuming one shape. There is no top-level `error_code` or machine-readable error type field anywhere.

## 12. Environment variables

From `.env.example` / `.env.production.example` / `config/settings.py` (`Environment` pydantic-settings class). Frontend-relevant ones are marked.

| Variable | Purpose | Frontend-relevant? |
|---|---|---|
| `DATABASE_URL` | Postgres/PostGIS connection | No (backend-only) |
| `SECRET_KEY` | Django secret | No |
| `DEBUG` | Django debug mode | No |
| `ALLOWED_HOSTS` | Django `Host:` header allowlist | No (but must include the Railway domain) |
| `CSRF_TRUSTED_ORIGINS` | Origins allowed to pass Django's CSRF check | **Yes** — must include the frontend's origin(s) |
| `CORS_ALLOWED_ORIGINS` | Origins allowed cross-origin cookie requests | **Yes** — must include the frontend's origin(s); currently appears misconfigured on the live deployment (§7) |
| `SESSION_COOKIE_SECURE` | Cookie `Secure` flag | Indirect — must be `true` in production, meaning the frontend must be served over HTTPS to receive/send the session cookie |
| `SECURE_SSL_REDIRECT`, `SECURE_HSTS_SECONDS` | HTTPS enforcement | No |
| `OPENCAGE_API_KEY`, `GEOCODING_PROVIDER` | Ingestion geocoding | No |
| `LLM_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_API_URL`, `OPPORTUNITY_KIND_CLASSIFIER_MODEL`, `OPPORTUNITY_KIND_CLASSIFIER_MIN_CONFIDENCE`, `OPPORTUNITY_DEDUPLICATION_EMBEDDING_MODEL` | Ingestion classification/dedup | No |
| `IMPORT_SCHEDULER_POLL_SECONDS`, `IMPORT_HEALTH_GRACE_SECONDS` | Scheduler internals | No |
| `GDAL_LIBRARY_PATH`, `GEOS_LIBRARY_PATH` | Local macOS GIS lib paths | No |
| `PORT` / `GUNICORN_BIND`, `WEB_CONCURRENCY`, `WEB_THREADS`, `WEB_TIMEOUT_SECONDS` | Gunicorn bind/tuning | No (see §14 re: port 8080) |

**On the frontend side**, nothing needs to be added to `.env` yet since no integration code exists — but when it does, expect at minimum a single `NEXT_PUBLIC_API_BASE_URL` (or server-only, depending on whether calls are proxied through Next.js route handlers — see §15) pointing at `https://civileubackend-mvp.up.railway.app`. No API key/token env var is needed for reads; auth is entirely cookie-based.

## 13. Local development setup

Documented in `README.md` and `deployment/README.md`:

- Requires Python 3.12, PostgreSQL+PostGIS+pgvector+pg_trgm, GDAL/GEOS.
- `docker compose -f compose.yaml -f compose.dev.yaml up --build` runs 4 services: `db`, one-shot `migrate` (runs migrations + `seed_sources`), `web` (Django dev server), `scheduler` (import polling). API lands on `http://localhost:8000`.
- Not needed for frontend work against the deployed instance, but relevant if the user wants a local backend for offline dev.

## 14. Docker / Railway configuration, and the port 8080 question

- **`Dockerfile`**: `EXPOSE 8000`, `CMD ["gunicorn", "config.wsgi:application", "--config", "deployment/gunicorn.conf.py"]`.
- **`deployment/gunicorn.conf.py`**: `bind = os.getenv("GUNICORN_BIND") or f"0.0.0.0:{os.getenv('PORT', '8000')}"`. This is a **platform-provided-`PORT` pattern**, standard for PaaS hosts like Railway/Heroku — the container listens on whatever port the platform injects via the `PORT` env var, defaulting to `8000` only if `PORT` isn't set.
- **No Railway-specific manifest exists in the repo** (`railway.json`/`railway.toml` — searched, not found). Railway is deploying this purely from the `Dockerfile` and its own auto-injected `PORT` env var, consistent with `README.md`'s explicit statement: *"The images contain no production domain... ports... are runtime configuration... CivilEU does not define a preferred hosting vendor."*
- **Verdict on port 8080:** it is very likely the value Railway has assigned to the container's internal `PORT` env var for this specific deployment (Railway commonly uses `8080` as its default injected port unless the app specifies otherwise). This is **purely an internal/container-level detail** — Railway's edge terminates public HTTPS traffic on port 443 at `civileubackend-mvp.up.railway.app` and proxies it internally to whatever port Gunicorn bound to. **The frontend must never put `:8080` (or any port) in the API base URL** — confirmed live: every request in this audit succeeded against plain `https://civileubackend-mvp.up.railway.app/...` with no port suffix, and response headers show Railway's edge proxy (`server: railway-hikari`, `x-railway-edge: ber1`) sitting in front. If port 8080 ever needs to be referenced anywhere, it would only be inside Railway's own service dashboard/config, never in frontend code.

## 15. OpenAPI / Swagger

- **Schema:** `GET /v1/openapi.json` — confirmed live, OpenAPI 3.1.0, matches source exactly (cross-checked against `opportunities/api.py`, `accounts/api.py`, `interactions/api.py`).
- **Interactive docs:** `GET /v1/docs` — Swagger UI (loaded from jsdelivr CDN), confirmed live (200, correct HTML shell).
- Recommendation: **treat the live `/v1/openapi.json` as the source of truth** for codegen (e.g. `openapi-typescript`) rather than hand-writing types, since it's auto-generated from the actual Pydantic/Ninja schemas and will drift-detect automatically if the backend changes.
- There is also a **separate, unrelated OpenAPI file in the repo**, `eu-youth-events-openapi.yaml` — this documents the *upstream* European Youth Portal API that CivilEU's ingestion adapter consumes, **not** the CivilEU API itself. Don't confuse the two.

## 16. Health endpoints

- `GET /health/live` → `200 {"status": "ok"}` — confirmed live
- `GET /health/ready` → `200 {"status": "ok"}` — confirmed live (checks DB connectivity per `config/health.py`)

Not directly useful to the frontend app itself, but useful for an uptime check or a "backend is down" banner if desired.

## 17. What's deployed and usable right now

Confirmed live and returning real, non-empty data:
- `GET /v1/opportunities` — **22 real opportunities** currently in the catalog (small dataset — expect an MVP-sized catalog, not thousands of records)
- `GET /v1/opportunities/{id}` — works (tested the 404 path; the 200 path is implied by list results containing valid ids)
- `GET /v1/openapi.json`, `GET /v1/docs` — live
- `GET /health/live`, `GET /health/ready` — live
- `/_allauth/browser/v1/auth/session`, `/_allauth/browser/v1/config` — live, functioning email/password auth config

Not exercised live (would require creating a real session/user or mutating data), but present and correctly wired in source: `/v1/users/me/preferences` (GET/PATCH), `/v1/bookmarks` (GET/PUT/DELETE), `/v1/interactions` (POST). Auth-gating on these was confirmed (`401` when unauthenticated).

## 18. What the frontend currently expects that the backend does not (yet) provide

The current frontend (`src/lib/events-data.ts`, `src/components/events/*`, `src/lib/auth-mock.ts`) is 100% mock data and was clearly designed against a UX vision, not this backend's actual schema. Concrete mismatches found by comparing the two directly:

| Frontend assumes | Backend reality |
|---|---|
| `category: "Climate" \| "Democracy" \| "Civic Tech" \| "Culture" \| "Community" \| "Education" \| "Volunteering" \| "Human Rights"` | **Does not exist.** `ARCHITECTURE.md` §10 explicitly states the MVP has no topic classification and does *not* "assign political topic tags to opportunities." The closest field is `kind`, a different, non-topical taxonomy (`WORKSHOP, CONFERENCE, VOLUNTEERING, SCHOLARSHIP, ...`). |
| `format: "Event" \| "Workshop" \| "Meetup" \| "Conference" \| "Volunteer opportunity" \| "Community gathering"` | Partially overlaps with `kind`, but not 1:1, and the backend explicitly says there is "no separate event-format dimension" — `kind` *is* the format. Needs a mapping table, not a passthrough. |
| `free: boolean` | **No price/cost field anywhere in the model.** Not planned in MVP scope per `ARCHITECTURE.md`. |
| `accessible: boolean` | **No accessibility field anywhere in the model.** |
| `interestScore` (drives "Most popular" sort) | **No popularity/ranking field.** `ARCHITECTURE.md` §10 explicitly excludes ranking/recommendation from the MVP. |
| `addedDaysAgo` (drives "Recently added" sort) | `Opportunity.created_at` exists in the DB model but **is not exposed in `OpportunityOut`** — would need a backend change to add it, or the frontend would need to drop this sort option. |
| `featured?: boolean` | **No such flag.** Frontend would need its own curation logic (e.g. pick the soonest/most complete record) or the backend would need a new field. |
| `europeWide?: boolean` | **No such flag.** Could potentially be inferred from `participation_mode === "ONLINE"` plus absence of a single country, but not a direct mapping. |
| `WHERE_OPTIONS` — fixed list of 8 hardcoded cities | Backend has **real, arbitrary `city`/`country_code` values** from whatever's actually in the catalog (currently sparse — many records have `city: null`), plus real `latitude/longitude/radius` distance filtering the mock UI doesn't use at all. The hardcoded city dropdown will need to become dynamic or radius-based. |
| Google / Apple social sign-in buttons (UI already present, correctly labeled "coming soon") | **Not implemented server-side at all.** Only local email/password via allauth headless exists. Correctly deferred in the UI already — don't wire these up until backend V5 (OIDC) lands. |
| `EventArt` — presumably illustrated/generated art per category | Backend actually provides a **real `image_url`** per opportunity (sourced from the upstream provider) — this is *better* than what the mock assumes, and should replace the illustration system for real data, with `EventArt` kept as a fallback for records where `image_url` is `null`. |

## 19. Potential integration blockers

1. **CORS is currently misconfigured on the live deployment** (§7) — confirmed via live preflight/GET tests, no `Access-Control-Allow-Origin` is returned for `localhost:3000` or any other tested origin. This blocks *all* browser-based calls from a separately-hosted frontend, cookie or not, once the frontend actually starts calling the API from a browser context. **Needs a `CORS_ALLOWED_ORIGINS` (and matching `CSRF_TRUSTED_ORIGINS`) update in Railway's environment variables** before any client-side integration work can be verified end-to-end. This is a backend-side fix — flagging per the "do not modify the backend yet" instruction, not fixing it here.
2. **Session-cookie auth across origins requires care.** If the frontend ends up on a different origin than the Railway backend (near-certain, e.g. `civileu.app` vs `civileubackend-mvp.up.railway.app`), the session cookie is cross-site from the browser's perspective. `SESSION_COOKIE_SAMESITE = "Lax"` will still attach the cookie on top-level navigations but **may not attach it on `fetch()`/XHR cross-origin requests** in all browsers unless things line up carefully (`credentials: "include"` on the frontend, correct CORS headers from the backend, HTTPS on both sides). This is the single biggest architectural risk for the auth integration and should be resolved (potentially via a Next.js server-side proxy/route handler that forwards cookies same-origin — see §20) before building the real sign-in flow.
3. **CSRF token plumbing.** Every authenticated write (`PATCH` preferences, `PUT`/`DELETE` bookmarks, and `POST /v1/interactions` when logged in) requires a valid CSRF token/cookie pair, on top of the session cookie. The frontend needs an explicit step to obtain the CSRF cookie (allauth issues one) and echo it back in an `X-CSRFToken` header — this is easy to miss and will silently 403 if skipped.
4. **No topic/category taxonomy from the backend at all**, but the current frontend design is built entirely around one (§18). This is a product/design decision, not just a wiring task — someone needs to decide whether to (a) repurpose `kind` as the browsable taxonomy and redesign the filter UI around it, (b) drop category filtering from V1 of the real integration, or (c) request a backend change. Recommend surfacing this to whoever owns the `civil_eu_backend` repo/product decisions, since `ARCHITECTURE.md` treats it as an explicit non-goal through MVP V3 at least.
5. **Small live dataset (22 opportunities).** Fine for wiring and testing, but not representative of a "full" catalog experience (pagination, infinite scroll, empty states for narrow filters will all look sparse). Good for functional testing, not for final visual QA.
6. ~~`query` free-text search behavior is unverified.~~ **Resolved during Milestone 1**: live-tested against the deployed catalog (`?query=Erasmus` correctly narrowed 22 results down to 3 real matches). Matching semantics (substring vs. trigram vs. which fields) still weren't inspected in `opportunities/services.py`, but the parameter demonstrably works end-to-end.
7. **No dedicated "current user" endpoint outside allauth.** `GET /v1/users/me/preferences` implicitly confirms auth state (401 vs 200) but there's no separate `/v1/users/me` with basic profile info (email, id) — that has to come from allauth's `/_allauth/browser/v1/auth/session` response instead, meaning the frontend's session/user state will be sourced from a different endpoint family than the rest of the app's data.
8. **`limit` has no documented server-side cap.** Don't assume the backend protects itself against `?limit=100000` — worth a quick live test before shipping an "infinite scroll" implementation that could hand the backend an unbounded query.

---

## 21. Milestone 1 status — implemented 2026-08-25

### Integrated

- **Public opportunities catalog** (`GET /v1/opportunities`) — server-rendered on `/events`, with real filters wired to actual backend query parameters (`kind`, `participation_mode`, `language`, `country`, `city`, `query`, `starts_after`/`starts_before` derived from a "When" quick-filter, `temporal_status=ended`), pagination via `limit`/`offset` behind a client-side "Load more".
- **Opportunity detail** (`GET /v1/opportunities/{id}`) — server-rendered on `/events/[id]`, 404s correctly on unknown/withdrawn ids via `next/navigation`'s `notFound()`.
- Both routes render live production data end-to-end — verified in a real browser against `https://civileubackend-mvp.up.railway.app`, not just typechecked against the schema.

### Not yet integrated (unchanged from §15/§19 — deliberately deferred)

- `/_allauth/` (sign-in/sign-up forms still call the frontend-only `mockAuthRequest` placeholder)
- `/v1/bookmarks` (the card "Save" button is still local-only UI state, same as the pre-integration mock)
- `/v1/users/me/preferences`
- `/v1/interactions`

### Architecture actually built

```text
Browser
  → Next.js Server Component (app/events/page.tsx, app/events/[id]/page.tsx)
      → src/lib/api/opportunities.ts (server-only)
          → src/lib/api/client.ts (server-only fetch wrapper, BACKEND_API_URL)
              → https://civileubackend-mvp.up.railway.app/v1/...

Browser (client-side "Load more" only)
  → same-origin /api/opportunities (Next.js Route Handler, src/app/api/opportunities/route.ts)
      → same src/lib/api/opportunities.ts data-access function
          → backend
```

The browser never calls the Railway origin directly — every request is either rendered server-side or proxied through a same-origin Route Handler. This was the point of the BFF layer: the deployed backend's CORS gap (§7) never becomes a blocker because the browser's only same-origin dependency is our own Next.js server.

Type layers, matching the plan in the integration brief:

- `src/lib/api/schema.gen.ts` — generated verbatim from the live `/v1/openapi.json` via `openapi-typescript` (re-run with `npm run gen:api-types` against `src/lib/api/openapi.snapshot.json`, which should be refreshed from the live schema whenever the backend contract changes).
- `src/lib/api/types.ts` — the backend DTOs (`OpportunityDTO`, `OpportunityPageDTO`, `OpportunityListQuery`), derived from the generated schema, plus the documented-but-not-wire-enforced enums (`OPPORTUNITY_KINDS`, `PARTICIPATION_MODES`, `ACTION_KINDS`).
- `src/lib/api/adapters/opportunity.ts` — `toOpportunityViewModel()`, the DTO → presentation boundary. Only formats real fields (kind/participation-mode/action-kind labels, HTML-stripped description, composed location string, language display name via `Intl.DisplayNames`). Fabricates nothing — there is no `category`, `free`, `accessible`, `interestScore`, or `featured` anywhere in the view model, matching the constraint in the integration brief.
- `src/lib/api/filters.ts` — the discovery-page filter vocabulary and the `OpportunityFilterState ↔ URL search params ↔ OpportunityListQuery` mapping. Every filter option maps to a real query parameter; there is no sort control (the backend has no `sort`/`ordering` parameter — its ordering is fixed and deterministic) and no topic/category filter (the backend has no such field).

### UI changes from the pre-integration mock

- `EventFilterBar`/`MobileFilters`/`MoreFiltersDrawer`: `Category`/`Format`/`Free`/`Accessible`/`Online` (all fake) replaced with `Kind`/`Format` (now = `participation_mode`)/`Language`/`Country`/`City`/`Show ended opportunities` (all real). The old `Format` filter (Event/Workshop/Meetup/...) was dropped entirely rather than kept as a fake duplicate of `Kind` — the backend explicitly has "no separate event-format dimension" (ARCHITECTURE.md §7.1).
- `EventsResultsHeader`: the sort dropdown (Recommended/Soonest/Most popular/Recently added) was removed outright — none of those are backend-supported, and three of the four (popular/recent/recommended) depend on fields (`interestScore`, `addedDaysAgo`) that don't exist on the real model.
- The "Featured this week" hero card and `FeaturedEventCard.tsx` were deleted — there is no `featured` concept on the backend, and fabricating one to fill that slot was explicitly out of scope.
- `EventArt`/`icons.tsx`: `CategoryIcon` (keyed by the fake topic taxonomy) became `KindIcon` (keyed by the real `kind` field, grouped into a small set of shapes since there's no 1:1 icon per kind). When a real `image_url` is present the card shows the actual photo; the illustrated gradient+icon is now purely a fallback for records without one (verified live: most current catalog rows have a real photo; a few — mostly Eurodesk Learning entries — fall back to the illustration, which is honest given they weren't geocoded/imaged at ingestion).
- `EventCard`/`OpportunityDetail` now link to a real `/events/{id}` detail route instead of `href="#"`.

### Backend contract observations from real integration testing (informational, not requests to change the backend)

- The live catalog is small (22 records at test time) and **every single one currently has `kind: "OTHER"`** — the LLM opportunity-kind classifier doesn't appear to be confidently classifying real production content into the more specific kinds yet. The `Kind` filter UI is fully wired and correct, but will look nearly useless against the current dataset until more records get a non-`OTHER` classification. Not a frontend bug — confirmed by filtering `kind=VOLUNTEERING` live and getting a genuine zero-result response from the backend.
- Confirmed CORS is still unfixed on the deployed instance as of this integration (§7/§19.1 stands) — irrelevant to Milestone 1 only because the BFF architecture avoids browser-to-Railway calls entirely. It remains a hard blocker for any future client-side-only fetch pattern (or for the eventual cookie-based auth integration), and for third parties consuming this API directly from a browser.
- `description` HTML is exactly as advertised (ARCHITECTURE.md §8.3: sanitized of script/style but still raw markup) — real records were observed containing `&nbsp;` entities and inline formatting. The frontend strips tags and decodes entities in the adapter layer rather than trusting `dangerouslySetInnerHTML`; worth keeping that defensive stance even though the backend claims sanitization.
- `image_url` reliability is good in practice — most catalog rows have one, sourced from the upstream provider (European Youth Portal / Eurodesk), confirmed rendering correctly for multiple real records during QA.
- No behavior change needed to `starts_after`/`starts_before` semantics beyond what §10 already documented — confirmed live that they only match rows with a non-null `starts_at` (deadline-only opportunities are correctly excluded from date-range filtering, not an edge case the frontend needs to work around further).

---

## 20. Frontend integration plan, in priority order

1. **Unblock CORS/CSRF on the backend side first** (§19.1). Nothing involving cookies can be verified end-to-end from a browser until `CORS_ALLOWED_ORIGINS`/`CSRF_TRUSTED_ORIGINS` on the Railway deployment include the frontend's actual origin(s) (both local dev, e.g. `http://localhost:3000`, and whatever the frontend's production domain will be). This is the single blocking prerequisite — flag it to whoever owns the backend deploy config.
2. **Decide the request-routing architecture**: direct browser → Railway calls with `credentials: "include"`, vs. a Next.js server-side proxy (Route Handlers / Server Actions) that forwards cookies same-origin. Given the cross-site cookie risk (§19.2) and that this is a Next.js app (which makes a same-origin proxy cheap to build), a thin server-side proxy is the safer default — worth a deliberate decision before writing any fetch code.
3. **Generate typed API types from `/v1/openapi.json`** (e.g. `openapi-typescript`) rather than hand-writing interfaces, so schema drift is caught automatically. Re-run whenever the backend changes.
4. **Wire the read-only catalog first** (`GET /v1/opportunities`, `GET /v1/opportunities/{id}`) — no auth required, no CORS-credentials complexity (still needs basic CORS allow, just not `Allow-Credentials`), lowest risk, immediately replaces `src/lib/events-data.ts`. This also forces the category/format taxonomy decision (§19.4) early, since `EventsPage`/`useEventFilters`/`EventFilterBar` all need to be redesigned around real fields (`kind`, `participation_mode`, `country_code`/`city`, real lat/lon+radius) instead of the mocked `category`/`format`/`free`/`accessible`/`interestScore`.
5. **Wire authentication** (allauth headless: signup, login, logout, session-check) once CORS/CSRF are confirmed working — replace `src/lib/auth-mock.ts` and wire `SignInForm`/`SignUpForm`. Leave the Google/Apple buttons as "coming soon" (already correctly labeled) since there's no backend support.
6. **Wire bookmarks** (`GET/PUT/DELETE /v1/bookmarks`) — directly replaces the local-only `savedIds` state in `useEventFilters.ts`; requires auth to be working first.
7. **Wire preferences** (`GET/PATCH /v1/users/me/preferences`) — no current frontend UI consumes this yet, so this is additive; useful for a future "near me" / radius-based filter once auth exists.
8. **Wire interaction tracking** (`POST /v1/interactions` — impressions/opens/external-clicks) — lowest priority, purely analytics, works anonymously so it can be added incrementally without blocking on auth.
9. **Defer:** anything depending on backend features that don't exist yet — topic/category filtering as currently designed, price/accessibility filters, "popular"/"recently added" sort, "featured" event — until either the frontend design is adapted to the real schema or a backend change is explicitly requested and made (out of scope per this audit's "do not modify the backend" constraint).
