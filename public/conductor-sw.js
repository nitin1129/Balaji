/* Bus Radio conductor: keeps the passenger list on the phone for the road.

   Scoped to /conductor/. A passenger list page (/conductor/trips/<id>/passengers) is answered from
   the network first, and from the saved copy when the network fails or takes longer than 4 seconds
   (a bus out of signal). A good answer replaces the copy; a page that is gone or now sends the
   person to sign in deletes it. The app's own static files (/_next/static/) are kept the same way,
   so the saved page still has its styles and scripts. Nothing else is touched.

   The page asks for a save with a message {type: 'save', url, assets}; signing out deletes this
   cache and unregisters the worker (components/staff/conductor/OfflineReady.tsx). */

const CACHE = 'br-conductor-v1';
const LIST = /^\/conductor\/trips\/\d+\/passengers\/?$/;
const WAIT_MS = 4000;

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('br-conductor') && k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

/** A page answer that may be kept: a full, successful page from this site, not a redirect to sign in. */
const keepable = (res) => res && res.ok && !res.redirected && res.type === 'basic';

async function listPage(request, path) {
  const cache = await caches.open(CACHE);
  const network = fetch(request).then(async (res) => {
    if (keepable(res)) await cache.put(path, res.clone());
    else if (res.status === 404 || res.status === 403 || res.redirected) await cache.delete(path);
    return res;
  });
  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), WAIT_MS));
  try {
    const first = await Promise.race([network, timeout]);
    if (first) return first;
  } catch {
    // no network: the copy below
  }
  const saved = await cache.match(path);
  if (saved) return saved;
  try {
    return await network;
  } catch {
    return new Response('<!doctype html><meta charset="utf-8"><title>Offline</title><p>No signal, and this list was not saved on this phone yet.</p>', {
      status: 503,
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }
}

async function staticFile(request, key) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(request);
    if (res.ok && res.type === 'basic') await cache.put(key, res.clone());
    return res;
  } catch (error) {
    const saved = await cache.match(key);
    if (saved) return saved;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate' && LIST.test(url.pathname)) {
    event.respondWith(listPage(request, url.pathname));
    return;
  }
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(staticFile(request, url.pathname + url.search));
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  const port = event.ports && event.ports[0];
  if (data.type !== 'save' || typeof data.url !== 'string' || !LIST.test(data.url)) {
    if (port) port.postMessage({ ok: false });
    return;
  }
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      let ok = false;
      try {
        const res = await fetch(data.url, { credentials: 'same-origin', headers: { Accept: 'text/html' } });
        if (keepable(res)) {
          await cache.put(data.url, res);
          ok = true;
        }
        const assets = Array.isArray(data.assets) ? data.assets.filter((a) => typeof a === 'string' && a.startsWith('/_next/static/')).slice(0, 200) : [];
        await Promise.all(
          assets.map(async (a) => {
            try {
              const r = await fetch(a);
              if (r.ok) await cache.put(a, r);
            } catch {
              // a file that will not come: the page may lack it offline
            }
          }),
        );
      } catch {
        ok = false;
      }
      if (port) port.postMessage({ ok });
    })(),
  );
});
