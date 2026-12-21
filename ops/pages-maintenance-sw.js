// Replace the retired Web app's Workbox worker at the same registration URL.
self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    // Workbox names this cache using the registration scope. This cache holds
    // app assets. Study records and settings are stored separately.
    await caches.delete(`workbox-precache-v2-${self.registration.scope}`);
    await self.registration.unregister();
  })());
});
