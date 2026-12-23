/* hiu.sh service worker, written for this project (v0.0.28).
   It exists only so the app can show system notifications (Android's Chrome doesn't allow them from a
   page without one) and bring the app to the front when one is tapped. It doesn't cache anything,
   so updates still arrive the normal way. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
