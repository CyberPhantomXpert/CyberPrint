// CyberPrint Pay - Service Worker (v22)
const CACHE_NAME = 'cyberprint-v29';

// Lean customer + shared core cached on install (per-asset, non-atomic)
const CORE_ASSETS = [
  './',
  './index.html',
  './tools.html',
  './styles.css?v=1',
  './config.js?v=5',
  './icons.js?v=9',
  './doc-engine.js?v=16',
  './doc-tools-ui.js?v=14',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

// Operator/heavy/optional assets cached on first use (or via precache message)
const OPERATOR_ASSETS = [
  './admin.html',
  './manifest-admin.json',
  './smart-print.js?v=16',
  './qrcode.min.js',
  './duplicate-receipt.html',
  './receipt-templates.json',
  './lottie_light.min.js',
  './printer-printing.json',
  './html5-qrcode.min.js',
  './vendor/pdf.min.js',
  './vendor/pdf.worker.min.js',
  './vendor/pdf-lib.min.js'
];

const API_PATH_PREFIXES = ['/api/', '/upload', '/local-print-upload', '/events'];
const STATIC_EXT_RE = /\.(?:js|css|png|jpg|jpeg|webp|svg|ico|woff2?|ttf|json|wasm)$/i;
const HTML_EXT_RE = /\.html$/i;

function isApiPath(pathname) {
  return API_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function cacheKeyForHtml(url) {
  return url.origin + url.pathname;
}

function precacheList(cache, list) {
  return Promise.allSettled(
    list.map((asset) =>
      fetch(asset, { cache: 'reload' }).then((resp) => {
        if (resp && resp.ok) {
          const u = new URL(asset, self.location.href);
          const key = (u.pathname.endsWith('/') || HTML_EXT_RE.test(u.pathname)) ? cacheKeyForHtml(u) : asset;
          return cache.put(key, resp);
        }
        return null;
      })
    )
  );
}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => precacheList(cache, CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.map((k) => (k !== CACHE_NAME ? caches.delete(k) : null)))
    )
  );
  return self.clients.claim();
});

self.addEventListener('message', (e) => {
  if (!e.data || e.data.type !== 'cyberprint:precache-operator') return;
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => precacheList(cache, OPERATOR_ASSETS))
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  // NEVER intercept cross-origin requests (e.g. Supabase Storage / REST API)
  // or non-GET requests (file upload POSTs, update PATCHes).
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (isApiPath(url.pathname)) return;

  const isHtml = req.mode === 'navigate' || url.pathname.endsWith('/') || HTML_EXT_RE.test(url.pathname);
  const isVersioned = url.searchParams.has('v');
  const isStatic = isVersioned || STATIC_EXT_RE.test(url.pathname);

  if (isHtml) {
    // Network-first for HTML with cache update & query-agnostic offline fallback
    const key = cacheKeyForHtml(url);
    e.respondWith(
      fetch(req)
        .then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(key, copy)).catch(() => {});
          }
          return resp;
        })
        .catch(() =>
          caches.match(key).then((hit) => {
            if (hit) return hit;
            return caches.match(req, { ignoreSearch: true });
          }).then((hit) => {
            if (hit) return hit;
            if (req.mode === 'navigate') return caches.match('./index.html', { ignoreSearch: true });
            return null;
          }).then((hit) => hit || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }))
        )
    );
    return;
  }

  if (isStatic && isVersioned) {
    // Cache-first for immutable ?v= versioned local assets
    e.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((resp) => {
          if (resp && resp.ok) {
            const copy = resp.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
          }
          return resp;
        });
      }).catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || new Response('Offline', { status: 503 })))
    );
    return;
  }

  if (isStatic) {
    // Stale-while-revalidate for unversioned local static assets (vendor/*, icons, manifests, etc.)
    e.respondWith(
      caches.match(req).then((cached) => {
        const net = fetch(req)
          .then((resp) => {
            if (resp && resp.ok) {
              const copy = resp.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
            }
            return resp;
          })
          .catch(() => null);
        if (cached) {
          e.waitUntil(net);
          return cached;
        }
        return net.then((resp) => resp || new Response('Offline', { status: 503 }));
      })
    );
  }
});
