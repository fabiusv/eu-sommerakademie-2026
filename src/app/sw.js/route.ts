// Served at /sw.js. A Route Handler (rather than a public/ file) so the cache
// version can be tied to the current Vercel deployment — every new deployment
// gets a fresh CACHE_VERSION, so its activate handler drops the previous
// deployment's caches instead of leaving clients stuck on stale assets.
const CACHE_VERSION =
  process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.VERCEL_DEPLOYMENT_ID ?? String(Date.now());

function serviceWorkerScript(version: string) {
  return `// Auto-generated for deployment ${version}. Do not edit directly.
const CACHE_VERSION = ${JSON.stringify(version)};
const SHELL_CACHE = \`shell-\${CACHE_VERSION}\`;
const ASSET_CACHE = \`assets-\${CACHE_VERSION}\`;
const OFFLINE_URL = "/offline.html";

const PRECACHE_URLS = [
  OFFLINE_URL,
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== SHELL_CACHE && key !== ASSET_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isNextStaticAsset(url) {
  return url.pathname.startsWith("/_next/static/");
}

function isSameOriginStaticAsset(url) {
  return (
    url.pathname.startsWith("/icons/") ||
    url.pathname.startsWith("/model/") ||
    url.pathname.startsWith("/world/") ||
    url.pathname === "/favicon.ico" ||
    url.pathname === "/apple-icon.png" ||
    url.pathname === "/manifest.webmanifest"
  );
}

async function cacheFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) cache.put(request, response.clone());
  return response;
}

async function networkWithOfflineFallback(request) {
  try {
    return await fetch(request);
  } catch (err) {
    const cache = await caches.open(SHELL_CACHE);
    const offline = await cache.match(OFFLINE_URL);
    if (offline) return offline;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API routes — event/opportunity data must always be fetched
  // fresh, never served from a cache.
  if (url.pathname.startsWith("/api/")) return;

  if (isNextStaticAsset(url) || isSameOriginStaticAsset(url)) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(networkWithOfflineFallback(request));
  }
});
`;
}

export function GET() {
  return new Response(serviceWorkerScript(CACHE_VERSION), {
    headers: {
      "Content-Type": "application/javascript; charset=utf-8",
      "Cache-Control": "no-cache, must-revalidate",
      "Service-Worker-Allowed": "/",
    },
  });
}
