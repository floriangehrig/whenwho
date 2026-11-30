// A date vote offers the place with the most votes as the location (docs/features/meetings.md, Top place of a vote).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;
const LONG = 'Restaurant Zum Goldenen Hirschen am Alten Marktplatz, Musterstraße 12, 20095 Hamburg';

for (const [lang, width] of [['en', 1100], ['de', 360]]) {
  test(`date vote: take over the top place (${lang}, ${width}px)`, async ({ browser, baseURL }) => {
    const headers = { origin: baseURL };
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: width < 560 });
    await signIn(ctx, baseURL, 'Olga');
    await quiet(ctx);
    const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E place', kind: 'single', startDate: day(1), endDate: day(6) } })).json();
    const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
    const opt = (mid, n) => ({ id: mid, date: day(n), start: 19, end: 22, participants: 'all', title: 'Dinner', proposed: true, vote: 'voteA' });
    const put = await ctx.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
      meetings: [opt('mtgA', 2), opt('mtgB', 3), { ...opt('mtgC', 4), vote: 'voteB', title: 'Walk' }],
      questions: [{ type: 'check', label: 'Where?', place: true, options: [{ label: 'Pizza Place' }, { label: LONG }], link: { to: 'meetings', ids: ['mtgA', 'mtgB'] } },
        { type: 'radio', label: 'Anywhere?', place: true, options: [{ label: 'Harbour' }, { label: 'Park' }], link: { to: 'poll' } }] } });
    expect(put.ok(), await put.text()).toBe(true);
    const q = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.questions;
    const vote = async (name, extra) => { const g = await browser.newContext();
      const r = await g.request.put(`/api/polls/${id}/instances/${iid}/form`, { headers, data: { name, extra: { a: extra } } });
      expect(r.ok(), await r.text()).toBe(true); await g.close(); };

    await ctx.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const page = await ctx.newPage(), errs = watchErrors(page);
    const rows = (k) => page.locator(`[data-vplc="${k}"] .vplc-r`);
    // No votes: nothing to take over.
    await page.goto(`/?p=${id}&tab=meetings`);
    await expect(page.locator('[data-vg="voteA"]')).toBeVisible();
    await expect(page.locator('.vplc-r')).toHaveCount(0);

    // A tie shows both places; the meeting's own question wins over the whole-round one.
    const [own, all] = q, o = (x, i) => [x.options[i].id];
    await vote('Ann', { [own.id]: [own.options[0].id, own.options[1].id], [all.id]: o(all, 1) });
    await page.reload();
    await expect(rows('voteA')).toHaveCount(2);
    await expect(rows('voteB')).toHaveCount(1);
    await expect(rows('voteB')).toContainText('Park');

    // One clear winner: it becomes the location of every option of this vote, and only this vote.
    await vote('Ben', { [own.id]: o(own, 1) });
    await page.reload();
    await expect(rows('voteA')).toHaveCount(1);
    await expect(rows('voteA')).toContainText(LONG);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/vote-place-${lang}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const btn = await rows('voteA').locator('.btn').boundingBox();
    expect(btn.x + btn.width).toBeLessThanOrEqual(width);
    await rows('voteA').locator('[data-vplace]').click();
    await expect(rows('voteA')).toHaveCount(0);
    const locs = async () => Object.fromEntries((await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.meetings.map((m) => [m.id, m.location]));
    expect(await locs()).toEqual({ mtgA: LONG, mtgB: LONG, mtgC: '' });

    // Confirmed without taking it over: the Meeting set bar still offers it.
    await page.locator('[data-mtg="mtgC"] [data-mconfirm]').filter({ visible: true }).or(page.locator('[data-mtg="mtgC"] .vadm-m > summary').filter({ visible: true })).first().click();
    const item = page.locator('[data-mtg="mtgC"] .vadm-m[open] [data-mconfirm]');
    if (await item.isVisible().catch(() => false)) await item.click();
    await expect(page.locator('.tellbar')).toBeVisible();
    await expect(rows('*')).toContainText('Park');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/vote-place-bar-${lang}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await rows('*').locator('[data-vplace]').click();
    await expect(rows('*')).toHaveCount(0);
    expect((await locs()).mtgC).toBe('Park');

    // Others don't get the button.
    const guest = await browser.newContext(); await quiet(guest);
    const gp = await guest.newPage(); await gp.goto(`/?p=${id}&tab=meetings`);
    await expect(gp.locator('[data-mtg="mtgA"]').first()).toBeVisible();
    await expect(gp.locator('.vplc-r')).toHaveCount(0);
    await gp.close(); await guest.close();
    expect(errs).toEqual([]);
  });
}
