// Mở được khi mất mạng. Đổi số ở CACHE mỗi lần sửa danh sách FILES.
const CACHE = 'planner-v1';
const FONTS = ['hanken-grotesk-latin-ext-wght', 'hanken-grotesk-latin-wght', 'hanken-grotesk-vietnamese-wght', 'imbue-latin-ext-opsz', 'imbue-latin-opsz', 'imbue-vietnamese-opsz', 'playwrite-vn-fallback-wght'];
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'store.js', 'editor.js', 'vendor.js', 'icons.js', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', ...FONTS.map(f => `fonts/${f}-normal.woff2`)];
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
