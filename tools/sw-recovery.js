self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      try {
        for (const name of await caches.keys()) {
          if (name.startsWith("w3-atlas-")) await caches.delete(name);
        }
      } finally {
        await self.registration.unregister();
      }
    })(),
  );
});
