const prefix = "w3-atlas-";
const shell = prefix + "shell-" + build;
const pages = prefix + "pages-" + build;
const assets = prefix + "assets";
const shellFiles = new Set(precache.filter((path) => path.startsWith("/assets/")));

function cacheable(response) {
  return (
    response?.status === 200 &&
    response.type === "basic" &&
    !response.redirected &&
    !/(?:^|,)\s*no-store\s*(?:,|$)/iu.test(response.headers.get("cache-control") ?? "")
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      // Cache.addAll ignores no-store. Validate the whole shell before replacing any entry.
      const files = await Promise.all(
        precache.map(async (path) => {
          const response = await fetch(path, {
            cache: "reload",
            mode: "same-origin",
            redirect: "error",
          });
          if (!cacheable(response)) throw new Error("Cannot cache " + path);
          return { path, response };
        }),
      );
      const cache = await caches.open(shell);
      await Promise.all(files.map(({ path, response }) => cache.put(path, response)));
      await preserveImports();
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

// The first navigation predates clients.claim(). Fill gaps from the HTTP cache off the page.
self.addEventListener("message", (event) => {
  if (event.data?.type !== "cache-visit" || !Array.isArray(event.data.urls)) return;
  const files = new Set(event.data.urls).values();
  async function fill() {
    for (;;) {
      const next = files.next();
      if (next.done) return;
      try {
        const url = new URL(next.value);
        const path = url.pathname;
        if (url.origin !== self.location.origin || shellFiles.has(path)) continue;
        const page = path === "/atlas.json" || path.startsWith("/pages/");
        if (!page && !path.startsWith("/assets/") && !path.startsWith("/data/")) continue;
        const request = new Request(url, { cache: "force-cache", mode: "same-origin" });
        const response = await fetch(request);
        if (cacheable(response)) await (page ? putPage : putAsset)(request, response);
      } catch {
        // An unavailable resource must not prevent the rest of the visit being saved.
      }
    }
  }
  event.waitUntil(Promise.all([fill(), fill(), fill(), fill()]));
});

// Chromium can request old imports on controllerchange before the activate event runs.
async function preserveImports() {
  for (const name of await caches.keys()) {
    if (name === shell || !name.startsWith(prefix + "shell-")) continue;
    const old = await caches.open(name);
    for (const key of await old.keys()) {
      const { origin, pathname } = new URL(key.url);
      if (
        origin !== self.location.origin ||
        !pathname.startsWith("/assets/") ||
        shellFiles.has(pathname)
      )
        continue;
      const response = await old.match(key);
      if (cacheable(response)) await putAsset(key, response);
    }
  }
}

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        if (name.startsWith(prefix) && ![shell, pages, assets].includes(name))
          await caches.delete(name);
      }
      await self.clients.claim();
    })(),
  );
});

// Vite varies by Origin even for identical hashed modules.
async function match(name, request) {
  const response = await caches
    .match(request, { cacheName: name, ignoreVary: true })
    .catch(() => undefined);
  return cacheable(response) ? response : undefined;
}

async function asset(event, path) {
  const { request } = event;
  const cached = await match(shellFiles.has(path) ? shell : assets, request);
  if (cached) return cached;
  const response = await fetch(request);
  if (cacheable(response)) {
    event.waitUntil(putAsset(request, response.clone()));
  }
  return response;
}

async function networkFirst(event, navigation) {
  const { request } = event;
  // Map coordinates only affect the client. Keep one document across pans and selections.
  const url = new URL(request.url);
  url.search = "";
  const key = navigation ? url.href : request;
  try {
    const response = await fetch(request);
    if (cacheable(response)) {
      event.waitUntil(putPage(key, response.clone()));
    }
    return response;
  } catch {
    const cached = await match(pages, key);
    if (cached) return cached;
    if (!navigation) return Response.error();
    const home = /^\/ru(?:\/|$)/u.test(url.pathname) ? "/ru" : precache[0];
    return (await match(shell, home)) ?? Response.error();
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || request.headers.has("range") || request.cache === "no-store")
    return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;
  const navigation = request.mode === "navigate";
  if (pathname.startsWith("/assets/") || pathname.startsWith("/data/")) {
    event.respondWith(asset(event, pathname));
  } else if (navigation || pathname === "/atlas.json" || pathname.startsWith("/pages/")) {
    event.respondWith(networkFirst(event, navigation));
  }
});
