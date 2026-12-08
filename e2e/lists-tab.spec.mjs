// The Lists tab: always there for organisers, empty state, overview → one list, side by side on desktop (docs/features/todos.md, L1–L5).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const german = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });
const noSideways = (page) => page.evaluate(() => {
  const w = document.documentElement.clientWidth, out = [...document.querySelectorAll('#pane-lists *')]
    .filter((el) => el.offsetParent && el.getBoundingClientRect().right > w + 0.5).map((el) => el.className);
  return { scroll: document.documentElement.scrollWidth <= w, out };
});
const TODO = { type: 'signup', label: 'Wer bringt was', icon: '🍖', link: { to: 'poll' }, options: [
  { label: 'Brötchen für Samstag', section: 'Essen' }, { label: 'Salat', slots: 2, section: 'Essen' },
  { label: 'Hüttenschlüssel bei Frau Berger abholen', section: 'Auto & Haus' }] };

test('organiser: Lists is there before the first list; Packing list starts one; guests see no empty tab', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await signIn(owner, baseURL, 'Olga'); await quiet(owner); await german(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E lists', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const page = await owner.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}&tab=lists`);
  await expect(page.locator('#pane-lists .ls-empty')).toContainText('Noch keine Listen');
  expect(await noSideways(page)).toEqual({ scroll: true, out: [] });
  // One home: Questions no longer starts a to-do list.
  await page.goto(`/?p=${id}&tab=questions`);
  await expect(page.locator('#pane-questions [data-qtpl="radio"]')).toBeVisible(); // the empty state's starts
  await expect(page.locator('#pane-questions [data-qtpl="signup"]')).toHaveCount(0);

  // A guest sees no Lists tab while there is no list.
  const guest = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await quiet(guest);
  const gp = await guest.newPage();
  await gp.goto(`/?p=${id}`);
  await expect(gp.locator('.atabs [data-atab="answers"]')).toBeVisible();
  await expect(gp.locator('.atabs [data-atab="lists"], .atabs [data-amenu="lists"]')).toHaveCount(0);

  // Packing list adds the built-in list and opens it (one list: no back button).
  await page.goto(`/?p=${id}&tab=lists`);
  await page.locator('#pane-lists .ls-starts [data-lsnew="pack"]').click();
  await expect(page.locator('#pane-lists .ls-card')).toContainText('Packliste');
  await expect(page.locator('#pane-lists .qopt.tk.each').first()).toBeVisible();
  await expect(page.locator('#pane-lists .ls-back')).toHaveCount(0);
  expect(errs).toEqual([]);
});

test('two lists: overview → list → back on a phone, side by side on desktop, nothing overflows in German', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  await signIn(owner, baseURL, 'Olga'); await quiet(owner); await german(owner);
  const poll = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E two lists', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const g = await (await owner.request.get(`/api/polls/${poll.id}`)).json();
  const pack = { ...TODO, label: 'Packliste', icon: '🧳', options: [{ label: 'Regenjacke', each: true }, { label: 'Erste-Hilfe-Set', slots: 1 }] };
  const put = await owner.request.patch(`/api/polls/${poll.id}/instances/${g.instance.id}`, { headers, data: { questions: [pack, TODO] } });
  expect(put.status()).toBe(200);
  const page = await owner.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${poll.id}&tab=lists`);
  const rows = page.locator('#pane-lists .ls-r');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#pane-lists .ls-card')).toBeHidden(); // phone: only the overview
  expect(await noSideways(page)).toEqual({ scroll: true, out: [] });
  await rows.filter({ hasText: 'Wer bringt was' }).click();
  await expect(page.locator('#pane-lists .ls-ov')).toBeHidden();
  const card = page.locator('#pane-lists .ls-card');
  await expect(card).toContainText('Hüttenschlüssel');
  await card.locator('.qopt.tk', { hasText: 'Salat' }).locator('[data-qtask="claim"]').click();
  await expect(card.locator('.qopt.tk', { hasText: 'Salat' })).toHaveClass(/\bon\b/);
  await expect(card.locator('.tk-flt [data-tkf="mine"]')).toContainText('1');
  expect(await noSideways(page)).toEqual({ scroll: true, out: [] });
  await page.screenshot({ path: '.e2e-results/lists-tab-de-360.png', fullPage: true });
  await card.locator('[data-lsback]').click();
  await expect(rows.filter({ hasText: 'Wer bringt was' })).toContainText('1 für dich');

  // Desktop: overview and the open list side by side, no back button.
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.locator('#pane-lists .ls-ov')).toBeVisible();
  await expect(page.locator('#pane-lists .ls-card')).toBeVisible();
  await expect(page.locator('#pane-lists .ls-back')).toBeHidden();
  await expect(page.locator('#pane-lists .ls-d')).toBeVisible(); // boundingBox is null until the layout settles
  const [a, b] = await Promise.all([page.locator('#pane-lists .ls-ov').boundingBox(), page.locator('#pane-lists .ls-d').boundingBox()]);
  expect(b.x).toBeGreaterThan(a.x + a.width - 1);
  await page.screenshot({ path: '.e2e-results/lists-tab-desktop.png' });
  expect(errs).toEqual([]);
});
