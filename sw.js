/* hiu.sh service worker, written for this project (v0.0.28, push in v0.0.29).
   It exists only so the app can show system notifications (Android's Chrome doesn't allow them from a
   page without one) and bring the app to the front when one is tapped. It doesn't cache anything,
   so updates still arrive the normal way. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
// A push from the other player's browser (v0.0.29): it carries nothing, so the notification only says
// that a HiU arrived. Opening hiu.sh shows who pressed and the points.
self.addEventListener('push', e => {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    if (list.some(c => c.visibilityState === 'visible' && c.focused)) return; // you're looking at hiu.sh already
    return self.registration.showNotification('New HiU', { body: 'Someone pressed. Open hiu.sh to see it.', tag: 'hiush-push', renotify: true, icon: 'images/icon-192.png', badge: 'images/favicon-32.png', vibrate: [60, 40, 60] });
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
