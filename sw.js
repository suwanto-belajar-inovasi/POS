const CACHE_NAME = "pos-offline-v1";
const ASSETS = [
  "./",
  "./index.html",
  "./app.js",
  "./db.js",
  "./manifest.json",
  "https://cdn.tailwindcss.com",
  "https://unpkg.com/dexie/dist/dexie.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request).then((res) => res || fetch(e.request))
  );
});
