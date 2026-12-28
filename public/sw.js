// SellMyStar service worker. Keeps the app shell fast and shows a friendly page when offline.
// It never touches /api (money and account data always come live from the server).
const VERSION = 'sms-v11';
// The sign-in library lives on a CDN. Keep a copy so a slow or blocked CDN never signs people out.
const LIBS = ['https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js'];
const SHELL = ['/offline.html', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon.png'];

self.addEventListener('install', (e) => {
  // One missing file must never stop the app from installing, so each file is saved on its own.
  e.waitUntil(caches.open(VERSION).then((c) => Promise.allSettled([...SHELL.map((u) => c.add(u)), ...LIBS.map((u) => fetch(new Request(u, { mode: 'no-cors' })).then((r) => c.put(u, r)))])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'GET' && LIBS.includes(req.url)) {
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req.url);
      if (hit) return hit;
      try { const r = await fetch(req); c.put(req.url, r.clone()); return r; } catch (err) { return Response.error(); }
    }));
    return;
  }
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // Pages and code (html, js, css): always the newest version from the network. The saved copy is only used when the phone is offline,
  // so a slow connection never shows an old design.
  if (req.mode === 'navigate' || /\.(js|css|webmanifest)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const c = await caches.open(VERSION);
      try {
        const r = await fetch(req, { cache: 'no-cache' });
        if (r && r.ok && !r.redirected) c.put(req, r.clone());
        return r;
      } catch (err) {
        return (await c.match(req)) || (req.mode === 'navigate' && ((await c.match('/')) || (await caches.match('/offline.html')))) || Response.error();
      }
    })());
    return;
  }
  // Pictures: show the saved copy fast, refresh it in the background.
  if (/\.(png|webp|jpg|svg)$/.test(url.pathname)) {
    e.respondWith(caches.open(VERSION).then(async (c) => {
      const hit = await c.match(req);
      const net = fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
  }
});

// Phone alerts: show the message the server sent, and open the right page when it is tapped.
self.addEventListener('push', (e) => {
  let m = {}; try { m = e.data ? e.data.json() : {}; } catch (x) { m = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(m.title || 'SellMyStar', {
    body: m.body || '', icon: '/icons/icon-192.png', badge: '/icons/favicon.png', tag: m.tag || 'sms', renotify: true, data: { url: m.url || '/orders' },
  }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/orders', self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.location.origin) && 'focus' in c) { c.navigate(url).catch(() => {}); return c.focus(); }
    return self.clients.openWindow(url);
  }));
});
