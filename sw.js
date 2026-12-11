/* Service worker – 90 Ngày Lột Xác
   Mỗi lần cập nhật ứng dụng: tăng CACHE_VERSION để xóa bộ nhớ đệm cũ. */
const CACHE_VERSION='v8';
const CORE_CACHE = 'lotxac-core-' + CACHE_VERSION;   // index.html, manifest, icon
const RUNTIME_CACHE = 'lotxac-runtime-' + CACHE_VERSION; // thư viện Leaflet, file khác
const TILE_CACHE = 'lotxac-tiles';                    // ô bản đồ OpenStreetMap (giới hạn số lượng)
const AI_CACHE = 'lotxac-ai-mediapipe-0.10.14';      // thư viện + mô hình nhận dạng tư thế (đếm bằng camera)
const TILE_LIMIT = 200;                               // tối đa ~200 ô bản đồ (~3–5 MB)
const RUNTIME_LIMIT = 30;
const CORE = ['./', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CORE_CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  const keep = [CORE_CACHE, RUNTIME_CACHE, TILE_CACHE, AI_CACHE];
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => !keep.includes(k)).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function trim(name, max) {
  const c = await caches.open(name); const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}
function isCore(url) {
  return url.origin === location.origin && /(\/|index\.html|manifest\.webmanifest|icon-\d+\.png)$/.test(url.pathname);
}
function isAI(url) {
  return (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('/@mediapipe/tasks-vision@')) ||
         (url.hostname === 'storage.googleapis.com' && url.pathname.startsWith('/mediapipe-models/'));
}
function isTile(url) { return /(^|\.)tile\.openstreetmap\.org$/.test(url.hostname); }

self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // 1) Cache-first: index.html, manifest, icon (mở tức thì, chạy được khi mất mạng).
  //    Có tải bản mới ở nền để lần mở sau dùng bản mới.
  if (isCore(url)) {
    e.respondWith(caches.open(CORE_CACHE).then(async c => {
      const hit = await c.match(req, { ignoreSearch: true });
      const net = fetch(req).then(r => { if (r && r.ok) c.put(req, r.clone()); return r; }).catch(() => null);
      return hit || (await net) || c.match('./index.html');
    }));
    return;
  }
  // 2) Bộ nhận dạng tư thế: cache-first (file cố định theo phiên bản, ~10 MB, tải 1 lần rồi dùng offline).
  if (isAI(url)) {
    e.respondWith(caches.open(AI_CACHE).then(async c => {
      const hit = await c.match(req); if (hit) return hit;
      const r = await fetch(req); if (r && r.ok) c.put(req, r.clone()); return r;
    }));
    return;
  }
  // 3) Ô bản đồ: network-first, chỉ giữ tối đa TILE_LIMIT ô gần nhất.
  if (isTile(url)) {
    e.respondWith(fetch(req).then(r => {
      if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(TILE_CACHE).then(c => c.put(req, cp)).then(() => trim(TILE_CACHE, TILE_LIMIT)); }
      return r;
    }).catch(() => caches.match(req)));
    return;
  }
  // 4) Còn lại (thư viện Leaflet…): network-first, giới hạn RUNTIME_LIMIT mục.
  e.respondWith(fetch(req).then(r => {
    if (r && (r.ok || r.type === 'opaque')) { const cp = r.clone(); caches.open(RUNTIME_CACHE).then(c => c.put(req, cp)).then(() => trim(RUNTIME_CACHE, RUNTIME_LIMIT)); }
    return r;
  }).catch(() => caches.match(req)));
});
