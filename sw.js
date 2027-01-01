/*
 * ScholarScroll offline worker
 * ----------------------------
 * Caches only the local application shell, plus successful runtime responses
 * for covers, fonts and catalog data. Book text and PDFs remain user-controlled
 * through IndexedDB inside the reader.
 */
"use strict";

const VERSION = "v91";
const SHELL_CACHE = `scholarscroll-shell-${VERSION}`;
const RUNTIME_CACHE = `scholarscroll-runtime-${VERSION}`;
const API_CACHE = `scholarscroll-api-${VERSION}`;

const SHELL_ASSETS = [
  "./",
  "./index.html",
  "./css/styles.css?v=91",
  "./js/academic.js?v=91",
  "./js/data.js?v=91",
  "./js/api.js?v=91",
  "./js/backend.js?v=91",
  "./js/reader.js?v=91",
  "./js/app.js?v=91",
  "./js/vendor/qrcode.js?v=91",
  "./assets/academic/covers/academic-ai-foundations-agents.svg",
  "./assets/academic/covers/academic-applied-mathematics-calculus.svg",
  "./assets/academic/covers/academic-applied-mathematics-vector-calculus.svg",
  "./assets/academic/covers/academic-artificial-intelligence.svg",
  "./assets/academic/covers/academic-computer-networks.svg",
  "./assets/academic/covers/academic-computer-security.svg",
  "./assets/academic/covers/academic-database-system-concepts.svg",
  "./assets/academic/covers/academic-data-science-from-scratch.svg",
  "./assets/academic/covers/academic-deep-learning.svg",
  "./assets/academic/covers/academic-designing-iot.svg",
  "./assets/academic/covers/academic-elements-statistical-learning.svg",
  "./assets/academic/covers/academic-engineering-physics-aktu-2025-26-pyq.svg",
  "./assets/academic/covers/academic-foundations-data-science.svg",
  "./assets/academic/covers/academic-getting-started-arduino.svg",
  "./assets/academic/covers/academic-hands-on-ml.svg",
  "./assets/academic/covers/academic-internet-of-things.svg",
  "./assets/academic/covers/academic-introduction-to-algorithms.svg",
  "./assets/academic/covers/academic-iot-edge-architects.svg",
  "./assets/academic/covers/academic-knowledge-representation.svg",
  "./assets/academic/covers/academic-mathematics-machine-learning.svg",
  "./assets/academic/covers/academic-modern-cryptography.svg",
  "./assets/academic/covers/academic-multiagent-systems.svg",
  "./assets/academic/covers/academic-operating-systems.svg",
  "./assets/academic/covers/academic-pattern-recognition-ml.svg",
  "./assets/academic/covers/academic-pps-unit-1-notes.svg",
  "./assets/academic/covers/academic-practical-malware-analysis.svg",
  "./assets/academic/covers/academic-python-data-analysis.svg",
  "./assets/academic/covers/academic-python-programming-aktu-2025-26-pyq.svg",
  "./assets/academic/covers/academic-web-app-hackers-handbook.svg",
  "./assets/academic/covers/academic-computer-systems-programmers-perspective.svg",
  "./assets/academic/covers/academic-doing-data-science.svg",
  "./assets/academic/covers/academic-gaussian-processes.svg",
  "./assets/academic/covers/academic-iot-fundamentals.svg",
  "./assets/academic/covers/academic-planning-algorithms.svg",
  "./assets/academic/covers/academic-probabilistic-machine-learning.svg",
  "./assets/academic/covers/academic-programming-raspberry-pi.svg",
  "./assets/academic/covers/academic-r-for-data-science.svg",
  "./assets/academic/covers/academic-reinforcement-learning.svg",
  "./assets/academic/covers/academic-serious-cryptography.svg",
  "./assets/academic/covers/academic-sicp.svg",
  "./assets/academic/covers/academic-tangled-web.svg",
  "./assets/academic/covers/academic-engineering-chemistry-aktu-notes.svg",
  "./assets/academic/covers/academic-basic-electrical-engineering-2023-24.svg",
  "./assets/academic/covers/academic-electronics-engineering-2023-24.svg",
  "./assets/academic/covers/academic-engineering-physics-complete-notes.svg",
  "./assets/academic/covers/academic-engineering-mathematics-1-notes.svg",
  "./assets/academic/covers/academic-pps-complete-notes.svg",
  "./assets/academic/covers/academic-think-python.svg",
  "./assets/academic/covers/academic-open-data-structures.svg",
  "./assets/academic/covers/academic-pro-git.svg",
  "./assets/academic/covers/academic-linear-algebra-done-right.svg",
  "./assets/academic/covers/academic-mathematics-for-computer-science.svg",
  "./assets/academic/covers/academic-electric-circuits-dc.svg",
  "./assets/academic/covers/academic-think-java.svg",
  "./assets/academic/covers/academic-computer-networks-systems-approach.svg",
  "./assets/academic/covers/academic-cybok.svg",
  "./assets/academic/covers/academic-nist-sp-800-53r5.svg",
  "./assets/academic/covers/academic-enabling-things-to-talk.svg",
  "./assets/academic/covers/academic-raspberry-pi-beginners-guide.svg",
  "./assets/academic/covers/academic-linear-algebra-cherney.svg",
  "./assets/academic/covers/academic-precalculus-stitz-zeager.svg",
  "./assets/academic/covers/academic-university-physics-volume-1.svg",
  "./assets/academic/covers/academic-college-physics-2e.svg",
  "./assets/academic/covers/academic-chemistry-2e.svg",
  "./assets/academic/covers/academic-electric-circuits-ac.svg",
  "./assets/academic/covers/academic-electric-circuits-semiconductors.svg",
  "./assets/academic/covers/academic-electric-circuits-digital.svg",
  "./assets/academic/covers/academic-crafting-interpreters.svg",
  "./assets/academic/covers/academic-dive-into-deep-learning.svg",
  "./assets/academic/covers/academic-university-physics-volume-2.svg",
  "./assets/academic/covers/academic-calculus-volume-1.svg",
  "./assets/academic/covers/academic-automate-the-boring-stuff.svg",
  "./assets/academic/covers/academic-introduction-statistical-learning.svg",
  "./assets/academic/covers/academic-calculus-volume-2.svg",
  "./assets/academic/covers/academic-calculus-volume-3.svg",
  "./manifest.webmanifest",
  "./assets/fonts/inter-latin.woff2",
  "./assets/fonts/inter-latin-ext.woff2",
  "./assets/fonts/merriweather-latin.woff2",
  "./assets/fonts/merriweather-latin-ext.woff2",
  "./assets/logo-96.webp",
  "./assets/logo-emblem-96.webp",
  "./assets/favicon-32.png",
  "./assets/apple-touch-icon.png",
  "./assets/icon-192.png",
  "./assets/icon-512.png",
  "./assets/library-reading-room.jpg",
  "./assets/library-reading-room-480.avif",
  "./assets/library-reading-room-480.webp",
  "./assets/library-reading-room-800.avif",
  "./assets/library-reading-room-800.webp",
  "./assets/library-reading-room-1280.avif",
  "./assets/library-reading-room-1280.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      // Precache in small batches. A single addAll() of ~100 URLs can saturate
      // the browser's connection pool while the page is still fetching covers,
      // which showed up as timed-out cover requests in Lighthouse.
      const batchSize = 8;
      for (let index = 0; index < SHELL_ASSETS.length; index += batchSize) {
        const batch = SHELL_ASSETS.slice(index, index + batchSize);
        await Promise.all(
          batch.map((asset) =>
            cache.add(asset).catch((error) => {
              console.warn(`ScholarScroll could not precache ${asset}.`, error);
            })
          )
        );
      }
      // Wait for the page to show its update banner before taking over, so an
      // open reader or unsaved form is never reloaded mid-task.
    })()
  );
});

self.addEventListener("message", (event) => {
  if (event.data?.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL_CACHE, RUNTIME_CACHE, API_CACHE]);
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

const isCacheable = (response) => response && (response.ok || response.type === "opaque");

async function staleWhileRevalidate(request, cacheName) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (isCacheable(response)) cache.put(request, response.clone()).catch(() => {});
      return response;
    })
    .catch(() => null);
  return cached || network || Response.error();
}

/**
 * Navigations must always resolve to the cached shell when the origin is
 * unreachable *or* answering with an error status. A reverse proxy can return
 * 502/503 while the browser still reports itself as online, and in that case
 * the app should open from cache rather than show the proxy error page.
 */
async function navigationFirst(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (!response.ok) throw new Error(`Navigation returned HTTP ${response.status}.`);
    cache.put(request, response.clone()).catch(() => {});
    return response;
  } catch {
    const cached = await cache.match(request);
    if (cached) return cached;
    const shell = await cache.match("./index.html");
    if (shell) return shell;
    return Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // PDF.js reads byte ranges and aborts its own header probe. A worker-held
  // clone can keep that aborted stream open, so PDFs go straight to the
  // network (and the browser's normal HTTP cache).
  if (request.headers.has("range") || url.pathname.toLowerCase().endsWith(".pdf")) return;

  // The Python/SQLite backend must never be served from the offline cache:
  // sessions, entitlements, vouchers and device checks are live data.
  if (url.pathname.startsWith("/api/")) return;

  // Navigation requests always resolve to the application shell so hash routes
  // continue to work offline and after a refresh.
  if (request.mode === "navigate") {
    event.respondWith(navigationFirst(request));
    return;
  }

  if (url.origin === self.location.origin) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
    return;
  }

  if (url.hostname === "gutendex.com") {
    // Catalog responses are cached per query. Serving the cached page first
    // makes repeat visits instant, while the background fetch keeps it fresh.
    event.respondWith(staleWhileRevalidate(request, API_CACHE));
    return;
  }

  if (
    url.hostname.endsWith("gutenberg.org")
    || url.hostname.includes("fonts.googleapis.com")
    || url.hostname.includes("fonts.gstatic.com")
    || url.hostname.includes("cdn.jsdelivr.net")
  ) {
    event.respondWith(staleWhileRevalidate(request, RUNTIME_CACHE));
  }
});
