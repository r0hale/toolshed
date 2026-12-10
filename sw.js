// Caches only the app's own files so it opens offline. No user data is ever cached.
const V = 'toolshed-v2';
const FILES = ["./", "./core.js","./icon.svg","./index.html","./manifest.webmanifest","./style.css","./tools/business.js","./tools/data.js","./tools/design.js","./tools/dev.js","./tools/files.js","./tools/images.js","./tools/life.js","./tools/media.js","./tools/office.js","./tools/pdf.js","./tools/security.js","./tools/social.js","./tools/text.js","./tools/util.js","./vendor/JsBarcode.all.min.js","./vendor/js-yaml.min.js","./vendor/exceljs.min.js","./vendor/jszip.min.js","./vendor/marked.min.js","./vendor/pdf-lib.min.js","./vendor/pdf.min.js","./vendor/pdf.worker.min.js","./vendor/qrcode.js", "./icon-180.png", "./icon-192.png", "./icon-512.png", "./icon-maskable-512.png"];
self.addEventListener('install', e => { e.waitUntil(caches.open(V).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
