// Keeps a copy of the app on the device, so that it opens and works without a connection.
const CACHE = 'voice-cleaner';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  // Built files and the networks are never changed under the same name, so a kept copy stays good.
  const fixed = ['assets/', 'models/'].some((folder) => request.url.startsWith(self.registration.scope + folder));
  event.respondWith(fixed ? kept(request).then((found) => found ?? fresh(request)) : fresh(request).catch(() => fallback(request)));
});

const kept = async (request) => (await caches.open(CACHE)).match(request, { ignoreSearch: true, ignoreVary: true });

async function fresh(request) {
  const response = await fetch(request);
  if (response.status === 200) {
    const copy = response.clone();
    // A full disk must not stop the app from loading.
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
  }
  return response;
}

const fallback = async (request) => (await kept(request)) ?? Response.error();
