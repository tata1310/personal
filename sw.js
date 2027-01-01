// Mở được khi mất mạng. Đổi số ở CACHE mỗi lần sửa danh sách FILES.
const CACHE = 'planner-v6';
const FONTS = ['montserrat-latin-wght-normal', 'montserrat-vietnamese-wght-normal', 'newsreader-latin-opsz-normal', 'newsreader-vietnamese-opsz-normal', 'newsreader-latin-opsz-italic', 'newsreader-vietnamese-opsz-italic', 'playwrite-vn-fallback-wght-normal'];
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'editor.js', 'vendor.js', 'icons.js', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', ...FONTS.map(f => `fonts/${f}.woff2`)];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), old = await c.match(e.request, { ignoreSearch: true });
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
    // Sóng yếu: chờ mạng 3 giây rồi dùng bản đã lưu.
    if (!old) return net;
    return Promise.race([net.catch(() => old), new Promise(ok => setTimeout(() => ok(old), 3000))]);
  })());
});
