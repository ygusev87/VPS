// Offline support: keeps a copy of every file of the game on the device.
// Generated into dist/sw.js at build time (see vite.config.ts) with the file
// list and a version; a new build means a new version and a fresh copy.
const VERSION = '__VERSION__';
const FILES = __FILES__;
const CACHE = `electro-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(['./', ...FILES]))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('electro-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// Only immutable copies from our own static manifest. A navigation or a
// font request may have a different Origin header from install-time fetches.
const matchOptions = { cacheName: CACHE, ignoreVary: true };
const manifest = new Set(['./', ...FILES].map(path => new URL(path, self.location.href).href));

self.addEventListener('message', (event) => {
  const port = event.ports[0];
  if (event.data?.type !== 'offline-status' || !port) return;
  event.waitUntil((async () => {
    try {
      const entries = await (await caches.open(CACHE)).keys();
      const urls = new Set(entries.map(request => request.url));
      const ready = manifest.has(event.data.bundle) && [...manifest].every(url => urls.has(url));
      port.postMessage({ ready, version: VERSION });
    } catch {
      port.postMessage({ ready: false });
    }
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // The page itself: fresh from the network when online, the saved copy
    // otherwise — and on a weak connection after 3 s rather than a long wait.
    const saved = () => caches.match('./', matchOptions);
    const slow = new Promise((resolve) => setTimeout(resolve, 3000)).then(saved);
    event.respondWith(Promise.race([fetch(req).catch(saved), slow]).then((res) => res ?? fetch(req)));
    return;
  }
  // Everything else (scripts, models, voice) from the saved copy first.
  if (!manifest.has(req.url) || req.headers.has('range')) return;
  event.respondWith(caches.match(req, matchOptions).then((hit) => hit ?? fetch(req)));
});
