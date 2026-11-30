// Service worker: only for notifications (Web Push): chat messages and what happens in polls (answers, votes, meetings, questions, rounds). No caching, no offline mode.
// A push carries { kind, title, name, body, url, tag, poll, at, av?, icon?, badge? }, encrypted by the Worker (notifyEvent):
// av = the sender's emoji avatar, icon = signed link to their picture, badge = my unread chat messages (fallback for the app icon badge, see setBadge).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const pollOf = (u) => { try { return new URL(u).searchParams.get('p'); } catch (e) { return null; } };

// Safari (and every browser on iPhone / iPad) revokes the subscription when a push shows no notification, even with the page open.
const WEBKIT = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrome|Chromium|Android/.test(self.navigator.userAgent);

// App icon badge (iPhone / iPad Home Screen apps, installed desktop apps): unread chat messages + open to-dos, asked from
// GET /api/me/badge after every push (the session cookie goes along); the number in the push (unread chat only) is the fallback.
async function setBadge(fallback) {
  if (!self.navigator.setAppBadge) return;
  let n = typeof fallback === 'number' ? fallback : null;
  try { const r = await fetch('/api/me/badge', { credentials: 'include' }); if (r.ok) n = (await r.json()).n; } catch (x) {}
  if (n == null) return;
  try { await (n ? self.navigator.setAppBadge(n) : self.navigator.clearAppBadge()); } catch (x) {}
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: 'when-who', body: e.data ? e.data.text() : '' }; }
  // The badge runs next to the notification, so a slow answer never holds the notification back.
  e.waitUntil(Promise.all([setBadge(d.badge), (async () => {
    let seen = false;
    if (d.poll && d.kind !== 'test') {
      const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const here = wins.filter((w) => pollOf(w.url) === d.poll);
      here.forEach((w) => w.postMessage(d.kind === 'chat' ? { type: 'chat', poll: d.poll } : { type: 'event', poll: d.poll, kind: d.kind }));
      // Someone is looking at this poll right now: the page shows the message / answer itself.
      seen = here.some((w) => w.focused && w.visibilityState === 'visible');
      if (seen && !WEBKIT) return;
    }
    const who = d.name ? (d.av ? d.av + ' ' : '') + d.name : '';
    await self.registration.showNotification(d.title || 'when-who', {
      body: who ? who + ': ' + (d.body || '') : d.body || '',
      tag: d.tag || undefined, renotify: !!d.tag, icon: d.icon || '/apple-touch-icon.png', badge: '/apple-touch-icon.png',
      timestamp: d.at ? Date.parse(d.at) : Date.now(), data: { url: d.url || '/', poll: d.poll || null, kind: d.kind || '' }, ...(seen ? { silent: true } : {}),
    });
    if (seen) (await self.registration.getNotifications()).filter((n) => d.tag && n.tag === d.tag).forEach((n) => n.close());
  })()]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const { url, poll, kind } = e.notification.data || {};
  const target = new URL(url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = poll ? wins.find((x) => pollOf(x.url) === poll) : null;
    const tab = (() => { try { return new URL(target).searchParams.get('tab'); } catch (x) { return null; } })();
    // Already on that poll: open the chat / the tab there.
    if (w) { await w.focus(); w.postMessage(!kind || kind === 'chat' ? { type: 'openchat', poll } : { type: 'opentab', poll, tab }); return; }
    // The app is open elsewhere (an installed iPhone app only gets focused by openWindow): send that window to the page.
    const any = wins.find((x) => x.focused) || wins[0];
    if (any) {
      try { const n = await any.navigate(target); await (n || any).focus(); return; } catch (x) {}
      try { await any.focus(); any.postMessage({ type: 'go', url: target }); return; } catch (x) {}
    }
    await self.clients.openWindow(target);
  })());
});

// The browser replaced the subscription (expired keys): subscribe again and tell the server.
self.addEventListener('pushsubscriptionchange', (e) => {
  e.waitUntil((async () => {
    const old = e.oldSubscription;
    let sub = e.newSubscription;
    if (!sub) {
      const cfg = await fetch('/api/config').then((r) => r.json()).catch(() => ({}));
      if (!cfg.push) return;
      const k = cfg.push.replace(/-/g, '+').replace(/_/g, '/');
      const key = Uint8Array.from(atob(k + '==='.slice((k.length + 3) % 4)), (c) => c.charCodeAt(0));
      sub = await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    }
    const j = sub.toJSON();
    await fetch('/api/me/push', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys }) });
    if (old && old.endpoint !== j.endpoint)
      await fetch('/api/me/push', { method: 'DELETE', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: old.endpoint }) });
  })());
});
