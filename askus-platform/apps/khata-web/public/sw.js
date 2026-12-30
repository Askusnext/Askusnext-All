// Shows notifications while the page is closed. It keeps no pages or data, because everything is read live from the server.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* shown as a plain note below */ }
  e.waitUntil(self.registration.showNotification(String(m.title || 'Askus Khata'), { body: m.body ? String(m.body) : undefined, icon: '/khata/icon-192.png', badge: '/khata/icon-192.png', data: { link: m.link, shop: m.shop } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  // Only our own pages open, whatever the message says.
  const link = String(e.notification.data?.link || '/app');
  const url = new URL(`/khata${link}`, self.location.origin);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/khata/')) return;
  if (e.notification.data?.shop && url.pathname.startsWith('/khata/app')) url.searchParams.set('shop', e.notification.data.shop);
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
    const open = all.find((c) => 'focus' in c && new URL(c.url).pathname.startsWith('/khata/'));
    if (!open) return self.clients.openWindow(url.href);
    await open.focus();
    return open.navigate(url.href).catch(() => self.clients.openWindow(url.href));
  }));
});
