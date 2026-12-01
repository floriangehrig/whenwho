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

test('motion: none with reduced motion', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL, { reducedMotion: 'reduce' });
  await page.goto(`/?p=${id}`);
  await expect(page.locator('[data-tab="group"]')).toBeVisible();
  for (const sel of ['[data-atab="people"]', '[data-atab="answers"]', '[data-tab="group"]', '[data-tab="mine"]', '#body [data-mon="1"]']) {
    const r = await clickAndLook(page, sel);
    expect(r.n, sel).toBe(0); expect(r.thumb, sel).toBe(false);
  }
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});
