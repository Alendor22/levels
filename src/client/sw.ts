const worker = self as unknown as ServiceWorkerGlobalScope;
const CACHE = "levels-bae-v8";
const ASSETS = [
  "./",
  "./index.html",
  "./build/src/client/app.js",
  "./build/src/client/dom.js",
  "./build/skills/audio/engine.js",
  "./manifest.json",
  "./favicon.svg",
  "./icon-180.png",
  "./icon-192.png",
  "./icon-512.png",
];

const assetPaths = new Set(
  ASSETS.map((asset) => new URL(asset, worker.location.href).pathname),
);

worker.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => worker.skipWaiting()),
  );
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("levels-bae-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => worker.clients.claim()),
  );
});

worker.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== worker.location.origin)
    return;
  event.respondWith(
    fetch(event.request)
      .then(async (response) => {
        if (response.ok && assetPaths.has(url.pathname)) {
          try {
            const cache = await caches.open(CACHE);
            await cache.put(event.request, response.clone());
          } catch {}
        }
        return response;
      })
      .catch(
        async () => (await caches.match(event.request)) ?? Response.error(),
      ),
  );
});
