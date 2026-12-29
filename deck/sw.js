const CACHE_NAME = 'tsumugi-deck-shell-v19';
const SHELL_ASSETS = [
  './',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './vault/meta.json'
];

// Clone into a clean non-redirected Response (prevents Safari/Chrome PWA navigation failure)
async function cleanResponse(res) {
  if (!res.redirected) return res;
  const body = await res.arrayBuffer();
  return new Response(body, {
    status: res.status,
    statusText: res.statusText,
    headers: res.headers,
  });
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(
        SHELL_ASSETS.map((url) =>
          fetch(url, { cache: 'no-cache' })
            .then((res) => (res.ok ? cleanResponse(res).then((c) => cache.put(url, c)) : null))
            .catch(() => null)
        )
      ))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET') return;

  // Encrypted vault files are managed directly in IndexedDB after decryption
  if (url.pathname.includes('/vault/') && url.pathname.endsWith('.enc')) {
    return;
  }

  // Handle top-level page navigations safely (never return a redirected response!)
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch('./', { cache: 'no-cache' })
        .then(async (res) => {
          const clean = await cleanResponse(res);
          const copy = clean.clone();
          caches.open(CACHE_NAME).then((c) => c.put('./', copy));
          return clean;
        })
        .catch(() => caches.match('./'))
    );
    return;
  }

  // Bypass SW completely for live clock calibration probes (?clk=...)
  if (url.searchParams.has('clk')) {
    return;
  }

  // Network-first for meta.json so new track updates are picked up when online
  if (url.pathname.endsWith('/meta.json')) {
    event.respondWith(
      fetch(event.request)
        .then(async (res) => {
          const clean = await cleanResponse(res);
          const copy = clean.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
          return clean;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }

  // Cache-first for static app shell assets
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request).then(async (res) => {
        if (res.ok && !res.redirected && url.origin === location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(event.request, copy));
        }
        return res;
      });
    })
  );
});
