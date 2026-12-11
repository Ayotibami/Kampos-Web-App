// Kampos PWA Service Worker
// Precaches a small public app shell at install time, then caches static
// assets (cache-first), HTML pages (network-first — always tries for the
// current deploy, only falls back to cache when genuinely offline), and
// external images from Cloudinary/Giphy (cache-first) as they're actually
// visited. API data is NOT cached here — that lives in a client-side
// IndexedDB layer (see src/lib/dataCache.ts).

// Bumped so this deploy also clears out anything a browser cached under the
// old strategy below (activate already deletes any cache key that isn't the
// current one) — without this, a browser that's already got the old,
// stale-served HTML sitting in its cache wouldn't get a clean slate just
// from this file changing.
const STATIC = "kampos-static-v4";
const IMAGES = "kampos-images-v1";

// A small, deliberately conservative app shell, precached at install time
// so a fresh install that goes offline before ever really using the app
// still has something real to show instead of falling straight to the
// bare offline-fallback HTML below. Only stable, non-personalized URLs —
// NOT /feed, /settings, /profile, or any other authenticated route. Those
// are per-session/per-user; precaching one visitor's authenticated HTML
// (or a redirect-to-login for whoever isn't signed in yet) would risk
// serving stale or flat-out wrong content offline, especially on a shared
// device. Everything here is either genuinely static or identical for
// every visitor, so there's nothing session-specific to get stale or wrong.
const APP_SHELL = [
  "/",
  "/login",
  "/manifest.json",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/icon-180.png",
  // The four UI sound effects (see src/lib/sounds.ts) — tiny, static,
  // identical for every visitor, so they belong here for the same reason
  // the icons above do: precached at install time so even a fresh install
  // that goes offline immediately still has them, not just a browser that
  // happened to already visit while online.
  "/sounds/tap.mp3",
  "/sounds/pop.mp3",
  "/sounds/whoosh.mp3",
  "/sounds/delete.mp3",
];

// ── Lifecycle ──────────────────────────────────────────────────────────────

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(STATIC)
      .then((cache) =>
        Promise.all(
          APP_SHELL.map((url) =>
            fetch(url)
              .then((res) => {
                if (res.ok) return cache.put(url, res);
              })
              // A single flaky/unreachable URL shouldn't fail the whole
              // install — it just stays uncached until cacheFirst/
              // networkFirst picks it up on a real visit instead.
              .catch(() => {}),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== STATIC && k !== IMAGES)
          .map((k) => caches.delete(k)),
      ),
    ),
  );
  self.clients.claim();
});

// ── Fetch strategies ───────────────────────────────────────────────────────

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);

  // ── External images (Cloudinary, Giphy) → cache-first ─────────────────
  if (
    url.hostname === "res.cloudinary.com" ||
    url.hostname.includes("giphy.com")
  ) {
    e.respondWith(cacheFirst(e.request, IMAGES));
    return;
  }

  // ── ImageKit images → cache-first; video → browser handles it ─────────
  //     <video> streams with Range requests (206), which the Cache API can't
  //     store and which must never be answered from a cached full copy — so
  //     only plain image loads go through cacheFirst here.
  if (url.hostname === "ik.imagekit.io") {
    if (e.request.destination !== "video" && e.request.destination !== "audio" && !e.request.headers.has("range")) {
      e.respondWith(cacheFirst(e.request, IMAGES));
    }
    return;
  }

  // ── Same-origin only beyond this point ────────────────────────────────
  if (url.origin !== self.location.origin) return;

  // ── API proxy routes → let them pass through to the server untouched.
  //     API data is cached client-side in IndexedDB (see dataCache.ts);
  //     double-caching here in the SW only adds staleness and cache churn.
  if (url.pathname.startsWith("/api/")) return;

  // ── Static assets → cache-first ───────────────────────────────────────
  if (
    /\.(js|mjs|cjs|css|png|jpg|jpeg|gif|svg|ico|woff2?|ttf|otf|json|webp|avif|webm|mp4|mp3|xml|txt|rsc)$/.test(
      url.pathname,
    )
  ) {
    e.respondWith(cacheFirst(e.request, STATIC));
    return;
  }

  // ── Navigation / HTML pages → network-first ────────────────────────────
  // Was stale-while-revalidate (serve the cached copy instantly, refresh in
  // the background for *next* time) — that meant every navigation could
  // keep showing an old deploy's HTML (and, transitively, whatever old JS
  // chunks that HTML references) indefinitely, since nothing ever forced a
  // fetch of the *current* version onto the *current* navigation. Static
  // assets (JS/CSS/images, above) are fine staying cache-first — those
  // filenames are content-hashed per build, so a new deploy naturally gets
  // new URLs instead of colliding with a stale cache entry. HTML has no
  // such hash, so it's the one thing that actually needs to check the
  // network first, falling back to cache only when genuinely offline.
  e.respondWith(networkFirst(e.request, STATIC));
});

// ── Web Push ─────────────────────────────────────────────────────────────
// Only ever sent to a browser that explicitly subscribed — either the admin
// panel's own opt-in (src/lib/pushSubscription.ts) or a regular user's own
// (src/lib/notificationPush.ts) — this fires on EVERY push this service
// worker receives, but the backend only ever pushes to someone who actually
// subscribed in the first place, so there's nothing to further gate here.
// Both audiences share the same {title, body, url} payload shape (see
// KamposBackend's webpush.service.ts PushPayload) so this handler needs no
// per-audience branching at all.

self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    // Malformed/non-JSON payload — show nothing rather than crash the
    // handler, same "don't let one bad message break the rest" reasoning
    // as the raw ws gateway's own message parsing.
  }
  const title = data.title || "Kampos";
  // icon: the backend already picks the right one per notification (the
  // actor's own face, the content's media, or Kappy — see
  // notification.service.ts's buildPushIcon) — "/icons/icon-192.png" here
  // is only a defensive fallback for a malformed/old-shaped payload
  // missing the field entirely, not the normal path. badge (the small
  // monochrome status-bar glyph, Android only) stays the plain app icon
  // always — that one's about brand recognition in the notification
  // tray, not per-notification content, so it's never swapped per push.
  // image (the larger banner, Chrome-only) is simply omitted by
  // showNotification when data.image is undefined — no fallback needed.
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "",
      icon: data.icon || "/icons/icon-192.png",
      image: data.image,
      badge: "/icons/icon-192.png",
      data: { url: data.url || "/notifications" },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = e.notification.data?.url || "/notifications";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      // Focus an already-open tab on this origin rather than always opening
      // a new one — same "don't pile up duplicate tabs" instinct as any
      // native app's own notification-tap behavior.
      for (const client of list) {
        if ("focus" in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    }),
  );
});

// ── Helpers ────────────────────────────────────────────────────────────────

/** Serve from cache immediately, refresh cache in background. */
async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(req);
  if (cached) {
    fetch(req)
      .then((res) => {
        if (res.ok) cache.put(req, res.clone());
      })
      .catch(() => {});
    return cached;
  }
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

/** Try the network first and cache what comes back. Only fall back to
 *  whatever's cached (or, for a navigation with nothing cached either, a
 *  friendly offline page instead of a white error) when the network
 *  genuinely fails — i.e. actually offline, not just "cache existed." */
async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const cached = await cache.match(req);
    if (cached) return cached;
    // Only serve the offline fallback for navigation (HTML) requests, not
    // for API or asset requests that slipped through — those just fail.
    if (req.mode === "navigate") {
      return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kampos — Offline</title><style>body{font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100dvh;margin:0;background:#165abf;color:#fff;text-align:center;padding:2rem;}h1{font-size:1.5rem;margin-bottom:.5rem}p{opacity:.8}</style></head><body><div><h1>You\'re offline</h1><p>Connect to the internet and try again.</p></div></body></html>',
        { status: 200, headers: { "Content-Type": "text/html" } },
      );
    }
    throw new Error("Offline — resource not cached");
  }
}
