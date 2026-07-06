// Service worker — 开发期网络优先，离线时回退缓存。
const CACHE = 'iqav-v5';
const ASSETS = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'icon.svg',
  'src/main.js', 'src/decoder.js', 'src/analyzer.js', 'src/analyzer.worker.js', 'src/worker-pool.js',
  'src/scoring.js', 'src/db.js', 'src/ui.js', 'src/samples.js', 'src/docs.js', 'src/format.js',
  'lib/heic-decode.js', 'lib/exif.js'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(ASSETS.map((u) => cache.add(u).catch(() => {})));
    self.skipWaiting(); // 立即激活新 SW，不等旧 SW 退出
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    // 删除所有旧版本缓存（v1/v2 → v3）
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim(); // 立即接管所有页面
  })());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 网络优先：先请求最新资源，失败才回退缓存（离线可用）
  e.respondWith(
    fetch(request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(request, copy)).catch(() => {});
      return res;
    }).catch(() => caches.match(request).then((cached) => cached || new Response('离线', { status: 503 })))
  );
});
