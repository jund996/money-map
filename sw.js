// Offline support: keep the app's own files in a versioned cache. Data lives in IndexedDB, not here.
const VERSION = 'v0.21.0';
const CACHE = 'gagyebu-' + VERSION;
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/ui.js', 'js/util.js', 'js/db.js', 'js/store.js', 'js/calc.js', 'js/parse.js', 'js/backup.js', 'js/legacy.js', 'js/coach.js',
  'js/views/common.js', 'js/views/entry.js', 'js/views/ledger.js', 'js/views/stats.js', 'js/views/assets.js', 'js/views/more.js', 'js/views/coach.js', 'js/views/budget.js', 'js/views/real.js', 'js/views/lump.js', 'js/lump.js', 'js/views/trend.js', 'js/trend.js', 'js/groups.js', 'js/real.js', 'js/inbox.js', 'js/fx.js', 'js/networth.js', 'js/fixed.js', 'js/views/fixed.js', 'js/invest.js', 'js/alloc.js', 'js/report.js', 'js/divs.js', 'js/investcash.js', 'js/views/report.js', 'js/gift.js', 'js/rebalance.js', 'js/goals.js', 'js/cardplan.js', 'js/loans.js', 'js/views/plan.js', 'js/pension.js', 'js/views/invest.js', 'js/etfs.js', 'js/simulate.js', 'js/investplan.js',
  'vendor/sql-wasm.js', 'vendor/sql-wasm.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (ev) => {
  // cache: 'reload' skips the browser's HTTP cache, so a new version never stores old files.
  ev.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('gagyebu-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Network first for every app file, so a new version shows up on the next open.
// The cache is only used when the phone is offline.
self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const key = req.mode === 'navigate' ? 'index.html' : req;
  // A page request can't be copied with options, so it is rebuilt from its address.
  const net = req.mode === 'navigate' ? new Request(req.url, { cache: 'no-cache' }) : new Request(req, { cache: 'no-cache' });
  ev.respondWith(fetch(net).then((res) => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(key, copy)); }
    return res;
  }).catch(() => caches.match(key, { ignoreSearch: true })));
});
