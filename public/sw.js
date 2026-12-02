/* Roboo service worker: no offline cache; authentication is always checked by the app. */
self.addEventListener('push', event => {
  let notice = {};
  try { notice = event.data ? event.data.json() : {}; } catch { /* Ignore invalid payloads. */ }
  const url = typeof notice.url === 'string' && notice.url.startsWith('/') && !notice.url.startsWith('//') ? notice.url : '/#notifications';
  event.waitUntil(self.registration.showNotification(notice.title || 'Roboo', {
    body: notice.body || 'Roboo workspace notification', icon: '/roboo-mark.svg', badge: '/roboo-mark.svg', tag: notice.id, data: { url },
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/#notifications', self.location.origin);
  if (url.origin !== self.location.origin) return;
  event.waitUntil((async () => {
    const tabs = await clients.matchAll({type:'window', includeUncontrolled:true});
    for (const tab of tabs) if (new URL(tab.url).origin === url.origin) { await tab.navigate(url.href); await tab.focus(); return; }
    await clients.openWindow(url.href);
  })());
});
