/* Service worker: stores the whole app and the full KJV text on the phone so it works offline.
   App files are refreshed from the network whenever the phone is online. */
const VERSION = 'v2';
const CACHE = `bible-calendar-${VERSION}`;

const SHELL = [
  './',
  'index.html',
  'styles.css',
  'bible.js',
  'app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'data/plan.json',
  'data/books.json',
];
const BOOKS = Array.from({ length: 66 }, (_, i) => `data/kjv/${String(i).padStart(2, '0')}.json`);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(SHELL);
    // Bible text: fetch in the background; failures are retried on first use.
    await Promise.all(BOOKS.map(u => cache.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('bible-calendar-') && k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  const isBibleText = new URL(req.url).pathname.includes('/data/kjv/');
  event.respondWith(isBibleText ? cacheFirst(req) : networkFirst(req));
});

// Bible text never changes: serve it from the phone.
async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req, { ignoreSearch: true });
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone());
  return res;
}

// App files: get the latest when online (so updates arrive on their own),
// fall back to the saved copy when offline or the network is slow.
async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  const key = req.mode === 'navigate' ? 'index.html' : req;
  const network = fetch(req).then(res => {
    if (res.ok) cache.put(key, res.clone());
    return res;
  });
  const timeout = new Promise(resolve => setTimeout(resolve, 3000));
  try {
    const res = await Promise.race([network, timeout]);
    if (res && res.ok) return res;
  } catch (e) { /* offline */ }
  const hit = await cache.match(key, { ignoreSearch: true });
  if (hit) return hit;
  return network.catch(() => Response.error());
}
