// App icon badge (docs/features/home-tabs.md): the page and the service worker (public/sw.js).
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('opening a poll page keeps open to-dos in the app icon badge', async ({ browser, baseURL }) => {
  const me = await browser.newContext();
  await signIn(me, baseURL, 'Mia'); await quiet(me);
  const headers = { origin: baseURL };
  // Any poll page (opened from a notification, say).
  const made = await me.request.post('/api/polls', { headers, data: { title: 'Badge poll', kind: 'single', startDate: day(1), endDate: day(3) } });
  expect(made.status()).toBe(201);
  const id = (await made.json()).id;
  await me.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
    window.badges = [];
    Object.defineProperty(navigator, 'setAppBadge', { value: async (n) => { window.badges.push(n); } });
    Object.defineProperty(navigator, 'clearAppBadge', { value: async () => { window.badges.push(0); } });
  });
  // The server has 3 waiting; the poll page itself knows of no to-dos.
  await me.route('**/api/me/badge', (r) => r.fulfill({ json: { n: 3, chat: 0, todo: 3 } }));
  const page = await me.newPage(), errors = watchErrors(page);
  await page.goto('/?p=' + id);
  await expect.poll(() => page.evaluate(() => window.badges)).toContain(3);
  await page.waitForTimeout(800);
  expect(await page.evaluate(() => window.badges.filter((n) => n !== 3))).toEqual([]);
  // Leaving the app asks again (what was just done here).
  const asked = page.waitForRequest('**/api/me/badge');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await asked;
  expect(errors).toEqual([]);
});

// Runs public/sw.js with a fake worker scope and delivers one push.
async function push({ ua, focused, fetch }) {
  const on = {}, log = { shown: [], closed: 0, badge: [] };
  const self = {
    addEventListener: (k, f) => { on[k] = f; }, location: { origin: 'https://x.test' },
    navigator: { userAgent: ua, setAppBadge: async (n) => log.badge.push(n), clearAppBadge: async () => log.badge.push(0) },
    clients: { matchAll: async () => (focused ? [{ url: 'https://x.test/?p=a', focused: true, visibilityState: 'visible', postMessage() {} }] : []) },
    registration: {
      showNotification: async (t, o) => { log.shown.push(o); },
      getNotifications: async () => log.shown.map((o) => ({ tag: o.tag, close: () => { log.closed++; } })),
    },
  };
  vm.runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), { self, fetch, URL, Date, Promise });
  let done;
  on.push({ data: { json: () => ({ kind: 'chat', title: 'T', poll: 'a', tag: 'chat-a', badge: 1 }) }, waitUntil: (p) => { done = p; } });
  return { log, done };
}
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const CHROME = 'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const four = async () => ({ ok: true, json: async () => ({ n: 4 }) });

test('service worker: badge from the server; iPhone always gets a notification', async () => {
  let r = await push({ ua: IOS, focused: true, fetch: four }); await r.done;
  expect(r.log.badge).toEqual([4]); expect(r.log.shown.length).toBe(1); expect(r.log.closed).toBe(1);
  r = await push({ ua: CHROME, focused: true, fetch: four }); await r.done;
  expect(r.log.shown.length).toBe(0);
  r = await push({ ua: IOS, focused: false, fetch: four }); await r.done;
  expect(r.log.shown.length).toBe(1); expect(r.log.closed).toBe(0);
  // A badge request that never answers doesn't hold the notification back.
  r = await push({ ua: IOS, focused: false, fetch: () => new Promise(() => {}) });
  await new Promise((f) => setTimeout(f, 50));
  expect(r.log.shown.length).toBe(1);
});
