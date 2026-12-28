import { startApp } from './ui/app.ts';

startApp();
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  // Private windows can refuse storage; the app then simply needs its connection.
  window.addEventListener('load', () => void keepForOffline().catch(() => {}));
}

async function keepForOffline(): Promise<void> {
  const { serviceWorker } = navigator;
  const first = !serviceWorker.controller;
  const inCharge = new Promise((resolve) => serviceWorker.addEventListener('controllerchange', resolve, { once: true }));
  await serviceWorker.register('./sw.js');
  if (!first) return;
  await inCharge;
  // On a first visit these arrived before the service worker could keep them.
  const loaded = performance.getEntriesByType('resource').map((entry) => entry.name);
  const own = loaded.filter((url) => url.startsWith(location.origin) && !url.endsWith('/sw.js'));
  await Promise.all([location.href, ...new Set(own)].map((url) => fetch(url)));
}
