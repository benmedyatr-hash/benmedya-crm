// Yönetim panelini "uygulama olarak kur" için. Veri önbelleğe alınmaz; önce ağ, olmazsa önbellek.
const SURUM = 'crm-yonetim-v11';
const ISKELET = ['./', 'index.html', '../ayar.js', '../sektorler.js?v=2', 'manifest.webmanifest', 'ikon-192.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SURUM).then(c => c.addAll(ISKELET.map(a => new Request(a, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('crm-yonetim') && k !== SURUM).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('push', e => {
  let v = {};
  try { v = e.data ? e.data.json() : {}; } catch (_) { v = { govde: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(v.baslik || 'CRM Yönetim', {
    body: v.govde || '', tag: v.etiket || undefined, icon: 'ikon-192.png', badge: '../app/rozet.png', data: { url: v.url }
  }));
});
// Dokununca panel "7 gün içinde bitecek" listesiyle açılır
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const hedef = new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    if (w) { try { await w.navigate(hedef); return await w.focus(); } catch (_) {} }
    return self.clients.openWindow(hedef);
  }));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    // no-cache: GitHub "10 dakika sakla" diyor; her açılışta değişti mi diye sorulur, yeni sürüm hemen gelir.
    fetch(e.request, { cache: 'no-cache' }).then(r => { const k = r.clone(); caches.open(SURUM).then(c => c.put(e.request, k)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('index.html')))
  );
});
