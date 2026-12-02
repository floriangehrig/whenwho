// Motion (docs/design.md): tabs, segmented controls and pagers animate on a click, never on a redraw, and not with reduced motion.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
// Clicks `sel`, then reads what is animating one frame later (script animations only, not CSS transitions).
const clickAndLook = (page, sel) => page.evaluate(async (q) => {
  document.querySelector(q).click();
  const running = () => document.getAnimations().filter((a) => a.constructor === Animation);
  const atOnce = running().length;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { n: Math.max(atOnce, running().length), pseudo: running().some((a) => a.effect.pseudoElement === '::after'),
    thumb: !!document.querySelector('.mo-thumb'),
    two: [...document.querySelectorAll('.mo-glide>:not(.on):not(.mo-thumb)')].some((x) => getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)'), width: document.documentElement.scrollWidth };
}, sel);
const settled = (page) => expect.poll(() => page.evaluate(() => document.querySelectorAll('.mo-thumb,.mo-glide').length)).toBe(0);

async function setUp(browser, baseURL, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, ...opts });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E motion', kind: 'single', startDate: day(1), endDate: day(50) } })).json();
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const ans = await ctx.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers: { origin: baseURL }, data: { name: 'Olga', entries: { [day(1)]: 'y', [day(45)]: 'y' } } });
  expect(ans.ok(), await ans.text()).toBe(true);
  const page = await ctx.newPage();
  return { ctx, page, id, errs: watchErrors(page) };
}

test('motion: tabs, segments and pagers animate, stay inside the phone width and clean up', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL);
  await page.goto(`/?p=${id}`);
  await expect(page.locator('[data-tab="group"]')).toBeVisible();

  // Poll tabs: pane and underline.
  let r = await clickAndLook(page, '[data-atab="people"]');
  expect(r.n).toBeGreaterThan(0); expect(r.pseudo).toBe(true); expect(r.width).toBeLessThanOrEqual(360);
  await expect(page.locator('#pane-people')).toBeVisible();

  // Tapping quickly ends on the last tab.
  await page.evaluate(() => ['meetings', 'questions', 'settings', 'answers'].forEach((k) => document.querySelector(`[data-atab="${k}"]`).click()));
  await expect(page.locator('#pane-answers')).toBeVisible();
  await expect(page.locator('#pane-settings')).toBeHidden();
  await expect(page.locator('.atabs .on')).toHaveAttribute('data-atab', 'answers');

  // My answer / Results: thumb and content; the button looks as without motion afterwards.
  const from = await page.locator('.ws-views .on').first().getAttribute('data-tab');
  const other = from === 'mine' ? 'group' : 'mine';
  r = await clickAndLook(page, `[data-tab="${other}"]`);
  expect(r.thumb).toBe(true); expect(r.two).toBe(false); expect(r.width).toBeLessThanOrEqual(360);
  await settled(page);
  await expect(page.locator(`[data-tab="${other}"]`)).toHaveClass(/on/);
  await page.evaluate(() => ['mine', 'group', 'mine', 'group', 'mine'].forEach((k) => document.querySelector(`[data-tab="${k}"]`).click()));
  await settled(page);
  await expect(page.locator('[data-tab="mine"]')).toHaveClass(/on/);

  // Month pager.
  r = await clickAndLook(page, '#body [data-mon="1"]');
  expect(r.n).toBeGreaterThan(0); expect(r.width).toBeLessThanOrEqual(360);

  // A redraw starts nothing.
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('[data-tab="group"]').click());
  await page.locator('#body .day[data-ov]').first().click();
  await expect(page.locator('#body .dpanel')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return { open: !!document.querySelector('#body .dpanel'), n: document.getAnimations().filter((x) => x.constructor === Animation).length }; })).toEqual({ open: false, n: 0 });

  // Home tabs, also after Back.
  await page.goto('/');
  await expect(page.locator('.htabs')).toBeVisible();
  r = await clickAndLook(page, '[data-hgo="polls"]');
  expect(r.thumb).toBe(true); expect(r.two).toBe(false); expect(r.width).toBeLessThanOrEqual(360);
  await settled(page);
  await page.goBack();
  await expect(page.locator('[data-hgo="inbox"]')).toHaveAttribute('aria-current', 'page');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// Clicks `sel` (twice when `twice`, one frame apart), then notes the height of `what` every frame until nothing slides any more.
const slideLook = (page, sel, what, twice = false) => page.evaluate(async ([q, w, tw]) => {
  const frame = () => new Promise((r) => requestAnimationFrame(r)), h = () => { const el = document.querySelector(w); return el ? Math.round(el.getBoundingClientRect().height) : 0; };
  const hs = [h()]; document.querySelector(q).click();
  if (tw) { await frame(); hs.push(h()); document.querySelector(q).click(); }
  let ghosts = 0, bad = 0;
  for (let i = 0; i < 60; i++) { await frame(); hs.push(h());
    document.querySelectorAll('.mo-ghost').forEach((g) => { ghosts++; if (g.querySelector('[id],[data-mcd],[name]') || !g.inert) bad++; });
    if (i > 2 && !document.getAnimations().some((a) => a.constructor === Animation)) break; }
  return { hs, ghosts, bad, left: document.querySelectorAll('.mo-ghost').length, width: document.documentElement.scrollWidth };
}, [sel, what, twice]);
const between = (hs) => hs.filter((x) => x > Math.min(hs[0], hs[hs.length - 1]) + 2 && x < Math.max(hs[0], hs[hs.length - 1]) - 2).length;

test('motion: folds and sections slide down and up, also when tapped twice quickly', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL);
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await ctx.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: { meetings: [
    { id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner', location: 'Town hall' },
    { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' }] } });
  expect(put.status(), await put.text()).toBe(200);
  await page.goto(`/?p=${id}&tab=meetings`);
  const row = '[data-mtg="mtgB"]', head = '[data-mcd="mtgB"]';
  await expect(page.locator(head)).toBeVisible();
  await page.evaluate(() => { const o = document.querySelector('.mcd.open [data-mcd]'); if (o) o.click(); });
  await expect(page.locator('.mcd.open')).toHaveCount(0);
  await page.waitForTimeout(400);

  // Opening slides the row's body down: the row passes through heights in between.
  let r = await slideLook(page, head, row);
  expect(r.hs[r.hs.length - 1]).toBeGreaterThan(r.hs[0] + 20); expect(between(r.hs)).toBeGreaterThan(1); expect(r.width).toBeLessThanOrEqual(360);
  await expect(page.locator(`${row} .mcd-b`)).toBeVisible();
  // Closing: a copy of the body (no ids, data-* or names; can't be tapped) slides up and is removed.
  r = await slideLook(page, head, row);
  expect(r.ghosts).toBeGreaterThan(0); expect(r.bad).toBe(0); expect(r.left).toBe(0); expect(between(r.hs)).toBeGreaterThan(1);
  await expect(page.locator(`${row} .mcd-b`)).toHaveCount(0);
  // Two quick taps end closed, with no copy left.
  r = await slideLook(page, head, row, true);
  expect(r.left).toBe(0); await expect(page.locator(`${row} .mcd-b`)).toHaveCount(0);

  // Settings sections (<details>): slide open, slide closed (open is removed at the end), a second tap turns it round.
  await page.locator('[data-atab="settings"]').click();
  const sec = '[data-sset="privacy"]', sum = `${sec} > summary`;
  await expect(page.locator(sec)).toBeVisible();
  const open = () => page.locator(sec).evaluate((d) => d.open);
  if (await open()) { await page.locator(sum).click(); await expect.poll(open).toBe(false); }
  r = await slideLook(page, sum, sec);
  expect(await open()).toBe(true); expect(between(r.hs)).toBeGreaterThan(1); expect(r.hs[r.hs.length - 1]).toBeGreaterThan(r.hs[0] + 20);
  const full = r.hs[r.hs.length - 1];
  r = await slideLook(page, sum, sec);
  expect(await open()).toBe(false); expect(between(r.hs)).toBeGreaterThan(1);
  r = await slideLook(page, sum, sec, true); // open, then close at once: ends closed
  expect(await open()).toBe(false);
  await page.locator(sum).click(); await page.waitForTimeout(30); await page.locator(sum).click(); await page.waitForTimeout(30); await page.locator(sum).click();
  await expect.poll(async () => (await open()) && Math.round(await page.locator(sec).evaluate((d) => d.getBoundingClientRect().height))).toBe(full);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

test('motion: none with reduced motion', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL, { reducedMotion: 'reduce' });
  await page.goto(`/?p=${id}`);
  await expect(page.locator('[data-tab="group"]')).toBeVisible();
  for (const sel of ['[data-atab="people"]', '[data-atab="answers"]', '[data-tab="group"]', '[data-tab="mine"]', '#body [data-mon="1"]']) {
    const r = await clickAndLook(page, sel);
    expect(r.n, sel).toBe(0); expect(r.thumb, sel).toBe(false);
  }
  await page.locator('[data-atab="settings"]').click();
  const d = page.locator('[data-sset="privacy"]'), was = await d.evaluate((x) => x.open);
  const r = await clickAndLook(page, '[data-sset="privacy"] > summary');
  expect(r.n).toBe(0); expect(await d.evaluate((x) => x.open)).toBe(!was);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});
