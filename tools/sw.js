const prefix = "w3-atlas-";
const shell = prefix + "shell-" + build;
const pages = prefix + "pages-" + build;
const assets = prefix + "assets";
const shellFiles = new Set(precache.slice(1));

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell);
      await cache.addAll(precache.map((path) => new Request(path, { cache: "reload" })));
      await self.skipWaiting();
    })(),
  );
});

// Cache.keys() returns insertion order. Trim in batches to avoid listing every tile on every write.
function boundedCache(name, limit) {
  let remaining = 0;
  let pending = Promise.resolve();
  return (request, response) => {
    pending = pending
      .then(async () => {
        const cache = await caches.open(name);
        if (remaining <= 0) {
          const keys = await cache.keys();
          const count = keys.length >= limit ? keys.length - limit + Math.ceil(limit / 8) : 0;
          await Promise.all(keys.slice(0, count).map((key) => cache.delete(key)));
          remaining = limit - keys.length + count;
        }
        await cache.put(request, response);
        remaining--;
      })
      .catch(() => {
        // Quota and storage restrictions must leave the network response usable.
        remaining = 0;
      });
    return pending;
  };
}
const putAsset = boundedCache(assets, 1024);
const putPage = boundedCache(pages, 64);

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (!name.startsWith(prefix) || [shell, pages, assets].includes(name)) continue;
        // Older tabs can still request their build's immutable imports.
        if (name.startsWith(prefix + "shell-")) {
          const old = await caches.open(name);
          for (const key of await old.keys()) {
            const { pathname } = new URL(key.url);
            if (!pathname.startsWith("/assets/") || shellFiles.has(pathname)) continue;
            const response = await old.match(key);
            if (response) await putAsset(key, response);
          }
        }
        await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// Vite varies by Origin even for identical hashed modules.
const match = (name, request) =>
  caches.match(request, { cacheName: name, ignoreVary: true }).catch(() => undefined);

async function asset(event, path) {
  const { request } = event;
  const cached = await match(shellFiles.has(path) ? shell : assets, request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.status === 200 && response.type === "basic") {
    event.waitUntil(putAsset(request, response.clone()));
  }
  return response;
}

async function networkFirst(event, navigation) {
  const { request } = event;
  // Map coordinates only affect the client. Keep one document across pans and selections.
  const key = navigation ? new URL(request.url).pathname : request;
  try {
    const response = await fetch(request);
    if (response.status === 200 && response.type === "basic") {
      event.waitUntil(putPage(key, response.clone()));
    }
    return response;
  } catch {
    const cached = await match(pages, key);
    if (cached) return cached;
    return (navigation ? await match(shell, precache[0]) : undefined) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range")) return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  const navigation = request.mode === "navigate";
  if (pathname.startsWith("/assets/") || pathname.startsWith("/data/")) {
    event.respondWith(asset(event, pathname));
  } else if (navigation || pathname === "/atlas.json" || pathname.startsWith("/pages/")) {
    event.respondWith(networkFirst(event, navigation));
  }
});
