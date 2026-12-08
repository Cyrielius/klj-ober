/* KLJ Bestelsysteem — service worker
 * - toont pushmeldingen, ook als het scherm uit staat of de app dicht is
 * - toont meldingen die de pagina zelf doorgeeft
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const ICON = '/favicon-192x192.png';
const BADGE = '/favicon-96x96.png';

function show(title, body, tag, url) {
  return self.registration.showNotification(title, {
    body,
    tag: tag || 'klj-order',
    renotify: true,
    icon: ICON,
    badge: BADGE,
    vibrate: [250, 120, 250, 120, 250],
    requireInteraction: false,
    data: { url: url || '/' },
  });
}

// Pushbericht van de server (Supabase edge function)
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (_) { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'KLJ Bestelsysteem';
  event.waitUntil((async () => {
    // Is de app open en zichtbaar? Dan meldt de app het zelf (met geluid).
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.some((c) => c.visibilityState === 'visible' && c.focused)) return;
    await show(title, data.body || '', data.tag, data.url);
  })());
});

// Melding uit de pagina zelf
self.addEventListener('message', (event) => {
  const d = event.data;
  if (d && d.type === 'NOTIFY') event.waitUntil(show(d.title, d.body, d.tag, d.url));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of wins) {
      if ('focus' in c) { await c.focus(); return; }
    }
    await self.clients.openWindow(url);
  })());
});
