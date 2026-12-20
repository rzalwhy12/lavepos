// Service Worker LavePOS — Aman untuk Multi-Tenant & Sesi Auth
// Strategi:
//   - Cache-first / stale-while-revalidate HANYA untuk aset statis publik
//     (`/_next/static/*`, gambar logo/icon, `/manifest.webmanifest`).
//   - Network-only untuk Supabase (`*.supabase.co`), `/api/*`, dan halaman SSR
//     agar sesi login & isolasi data antar tenant tidak pernah bocor/basi.

const CACHE_NAME = "lavepos-static-v1";
const PRECACHE_URLS = [
  "/lavepos-icon.png",
  "/lavepos-logo-wide.png",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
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
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Jangan pernah cache API backend, auth, atau Supabase
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/auth/")
  ) {
    return;
  }

  const isStaticAsset =
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/lavepos-") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/icon.png";

  if (!isStaticAsset) return;

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === "basic") {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(request, copy).catch(() => {});
            });
          }
          return response;
        })
        .catch(() => cached);
    })
  );
});
