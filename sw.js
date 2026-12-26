const CACHE_NAME = "preference-pwa-v173";
const BUILD_ASSETS = [];
const APP_SHELL = [
  "./",
  "index.html",
  "game.html",
  "game/",
  "styles.css",
  "app.js",
  "qr-creator.js",
  "logo.svg",
  "social-preview.png",
  "game-preview.png",
  "Pwa.svg",
  "manifest.webmanifest",
  "firebase-config.js",
  "icons/pwa-192.png",
  "icons/pwa-512.png",
  "icons/pwa-maskable-512.png",
  "icons/cards/spade-center.svg",
  "icons/cards/spade-corner.svg",
  "icons/cards/club-center.svg",
  "icons/cards/club-corner.svg",
  "icons/cards/diamond-center.svg",
  "icons/cards/diamond-corner.svg",
  "icons/cards/heart-center.svg",
  "icons/cards/heart-corner.svg",
  "fonts/share-tech-rus.ttf",
  ...BUILD_ASSETS
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;

  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  if (event.request.mode === "navigate") {
    event.respondWith(fetch(event.request).catch(() => caches.match("index.html")));
    return;
  }

  event.respondWith(
    fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request))
  );
});
