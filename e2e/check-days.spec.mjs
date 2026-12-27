// Check days: what blocks the selected days, in My answer (docs/features/calendars-and-busy.md, Check days).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

// Next month, from the 2nd to the 26th.
const now = new Date(), ym = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 8);
const day = (n) => ym + String(n).padStart(2, '0');
const at = (n, h, m = 0) => `${day(n).replace(/-/g, '')}T${String(h).padStart(2, '0')}${String(m).padStart(2, '0')}00`;
const ev = (uid, from, to, title) => ['BEGIN:VEVENT', `UID:${uid}`, `DTSTART${from}`, `DTEND${to}`, `SUMMARY:${title}`, 'END:VEVENT'];
const ICS = ['BEGIN:VCALENDAR', 'VERSION:2.0',
  ...ev('a', `:${at(5, 9, 30)}`, `:${at(5, 11)}`, 'Quarterly planning with the whole <b>sales</b> team and guests'),
  ...ev('b', `:${at(5, 18)}`, `:${at(5, 20)}`, 'Dentist'),
  ...ev('c', `;VALUE=DATE:${day(7).replace(/-/g, '')}`, `;VALUE=DATE:${day(8).replace(/-/g, '')}`, 'Trip'), 'END:VCALENDAR'].join('\r\n');

async function open(browser, baseURL, { lang = 'en', width = 1100, height = 812, touch = false, dark = false, fail = false } = {}) {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  const add = await ctx.request.post('/api/me/calendars', { headers, data: { name: 'Work', url: 'https://example.com/work.ics' } });
  expect(add.ok(), await add.text()).toBeTruthy();
  const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E check days', kind: 'single', startDate: day(2), endDate: day(26), answerMode: 'both', hourStart: 8, hourEnd: 22 } })).json();
  await ctx.addInitScript(([l, d]) => { localStorage.setItem('lang', JSON.stringify(l)); if (d) localStorage.setItem('theme', '"dark"'); }, [lang, dark]);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.route('**/api/me/calendars/*/busy*', (r) => (fail ? r.fulfill({ status: 502, contentType: 'application/json', body: '{"error":"nope"}' })
    : r.fulfill({ status: 200, contentType: 'text/calendar; charset=utf-8', body: ICS })));
  await page.goto(`/?p=${id}`);
  const mine = page.locator('[data-tab="mine"]');
  if (await mine.isVisible()) await mine.click();
  await expect(page.locator('#dgrid .day[data-day]').first()).toBeVisible();
  return { ctx, page, errs, look: page.locator('[data-look]'), panel: page.locator('#body .dpanel.look'), cell: (n) => page.locator(`#dgrid [data-day="${day(n)}"]`), group: (n) => page.locator(`[data-lkd="${day(n)}"]`) };
}
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(700).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

test('check days: shows what is on, never changes the answer, marks all selected days', async ({ browser, baseURL }) => {
  const { ctx, page, errs, look, panel, cell, group } = await open(browser, baseURL);
  await expect(cell(7)).toHaveClass(/\bbzf\b/);
  await look.click();
  await expect(look).toHaveAttribute('aria-pressed', 'true');
  await cell(5).click();
  await expect(group(5)).toContainText('09:30–11:00');
  await expect(group(5)).toContainText('Quarterly planning with the whole <b>sales</b> team');
  await expect(group(5)).toContainText('Dentist');
  await expect(group(5)).toContainText('Work');
  await expect(group(5)).toContainText('Still free: 8–9, 11–18, 20–22');
  await cell(7).click();
  await cell(12).click();
  await expect(group(7)).toContainText('All day');
  await expect(group(7)).toContainText('No free hours left');
  await expect(group(12)).toContainText('You have nothing on this day');
  await expect(panel.locator('h3')).toHaveText('3 days selected');
  // Only looked: nothing marked, nothing to send.
  await expect(page.locator('#dgrid .day:is(.y,.i,.m,.part)')).toHaveCount(0);
  await expect(page.locator('#saveBtn')).toBeDisabled();
  await expect(cell(12)).toHaveCSS('box-shadow', /0px 0px 0px 2px/); // also with the mouse still over it
  await expect.poll(() => page.evaluate(() => document.querySelector('.dpanel.look').getBoundingClientRect().bottom - document.getElementById('savebar').getBoundingClientRect().top)).toBeLessThanOrEqual(0);
  await shot(page, 'desk');

  // A second tap takes a day out; a drag selects a stretch.
  await cell(7).click();
  await expect(panel.locator('h3')).toHaveText('2 days selected');
  await panel.locator('[data-lookmark="i"]').click();
  await expect(cell(5)).toHaveClass(/\bi\b/);
  await expect(cell(12)).toHaveClass(/\bi\b/);
  await expect(cell(7)).not.toHaveClass(/\bi\b/);
  await expect(page.locator('#saveBtn')).toBeEnabled();
  await page.locator('[data-hist="ans:-1"]').click();
  await expect(page.locator('#dgrid .day.i')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await cell(14).scrollIntoViewIfNeeded();
  await page.evaluate(() => document.getElementById('dgrid').scrollIntoView({ block: 'center' }));
  const a = await cell(12).boundingBox(), b = await cell(14).boundingBox();
  await page.mouse.move(a.x + 20, a.y + 20); await page.mouse.down(); await page.mouse.move(b.x + 20, b.y + 20, { steps: 3 }); await page.mouse.up();
  await expect(panel.locator('h3')).toHaveText('3 days selected');

  // Escape clears the selection; a colour ends Check days and paints again.
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await page.locator('.brush [data-brush="y"]').click();
  await expect(look).toHaveAttribute('aria-pressed', 'false');
  await cell(5).click();
  await expect(cell(5)).toHaveClass(/\by\b/);
  await expect(panel).toHaveCount(0);

  // Hours view: the day's name and its hours select the day, no hour gets marked.
  await page.locator('[data-mode="slots"]').click();
  await look.click();
  const marked = await page.locator('#grid .slot:is(.sy,.si,.sm)').count();
  const hd = page.locator('#grid [data-fday]').nth(0), k = await hd.getAttribute('data-fday');
  await hd.click();
  await expect(page.locator(`[data-lkd="${k}"]`)).toBeVisible();
  await page.locator(`#grid .slot[data-k="${k}"]`).nth(3).click();
  await expect(panel).toHaveCount(0);
  expect(await page.locator('#grid .slot:is(.sy,.si,.sm)').count()).toBe(marked);
  await hd.focus(); await page.keyboard.press('Enter');
  await expect(panel).toBeVisible();
  await shot(page, 'hours');
  await page.locator('[data-tab="group"]').click();
  await expect(page.locator('.dpanel.look')).toHaveCount(0);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

for (const [lang, width, dark] of [['de', 360, false], ['de', 375, true]]) {
  test(`check days on a phone (${lang}, ${width}px)`, async ({ browser, baseURL }) => {
    const { ctx, page, errs, look, panel, cell, group } = await open(browser, baseURL, { lang, width, touch: true, dark });
    await look.tap();
    await shot(page, `on-${width}`);
    await cell(20).tap(); // low on the screen: the sheet opens under the finger
    await expect(panel).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.locator('#dgrid .day:is(.y,.i,.m)')).toHaveCount(0);
    await cell(5).tap();
    await cell(7).tap();
    await expect(group(5)).toContainText('Noch frei: 8–9, 11–18, 20–22 Uhr');
    await page.waitForTimeout(500);
    // Every day stays above the sheet, nothing is cut off sideways, the mark row stays in the sheet.
    const m = await page.evaluate(() => { const p = document.querySelector('.dpanel.look').getBoundingClientRect(), days = [...document.querySelectorAll('#dgrid [data-day]')].map((e) => e.getBoundingClientRect());
      return { page: document.documentElement.scrollWidth, top: p.top, low: Math.max(...days.map((r) => r.bottom)), high: Math.min(...days.map((r) => r.top)), mark: document.querySelector('.lk-m').getBoundingClientRect().bottom,
        cut: [...document.querySelectorAll('.lk-h b,.lk-e .tm,.lk-m .grow,.look h3,.sech')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.tagName) }; });
    await shot(page, `sheet-${width}`);
    await page.evaluate(() => { document.getElementById('lkb').scrollTop = 0; });
    await shot(page, `top-${width}`);
    expect(m.page).toBeLessThanOrEqual(width);
    expect(m.cut).toEqual([]);
    expect(m.mark).toBeLessThanOrEqual(812);
    expect(m.high).toBeGreaterThanOrEqual(48);
    expect(m.low).toBeLessThanOrEqual(m.top);
    await panel.locator('[data-lookmark="y"]').tap();
    await expect(page.locator('#dgrid .day.y')).toHaveCount(3);
    await panel.locator('[data-lookclear]').tap();
    await expect(panel).toHaveCount(0);
    await shot(page, `after-${width}`);
    await expect(page.locator('#saveBtn')).toBeEnabled();
    expect(errs, errs.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('check days: a calendar that fails to load is not shown as free', async ({ browser, baseURL }) => {
  const { ctx, look, cell, group } = await open(browser, baseURL, { fail: true });
  await look.click();
  await cell(5).click();
  await expect(group(5)).toContainText('Not all calendars could be loaded');
  await expect(group(5)).not.toContainText('nothing on this day');
  await ctx.close();
});

test('check days: other polls by name, other people only as busy', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL }, ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  expect((await ctx.request.patch('/api/me', { headers, data: { busyPolls: true } })).ok()).toBe(true);
  const make = async (data) => (await (await ctx.request.post('/api/polls', { headers, data: { kind: 'single', answerMode: 'both', hourStart: 8, hourEnd: 22, startDate: day(2), endDate: day(26), ...data } })).json()).id;
  const other = await make({ title: 'Book club' }), id = await make({ title: 'E2E others' });
  const iid = (await (await ctx.request.get(`/api/polls/${other}`)).json()).instance.id;
  const put = await ctx.request.post(`/api/polls/${other}/instances/${iid}/responses`, { headers, data: { name: 'Cleo', entries: { [day(5)]: { y: [19, 20, 21], m: [] } } } });
  expect(put.ok(), await put.text()).toBe(true);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.route(`**/api/polls/${id}`, async (r) => { const res = await r.fetch(), j = await res.json(); j.busy = [{ pid: 'p1', name: 'Alex', hours: { [day(5)]: [9, 10, 14] }, updatedAt: new Date().toISOString() }]; await r.fulfill({ response: res, json: j }); });
  await page.goto(`/?p=${id}`);
  await page.locator('[data-look]').tap();
  await page.locator(`#dgrid [data-day="${day(5)}"]`).tap();
  const g = page.locator(`[data-lkd="${day(5)}"]`);
  await expect(g).toContainText('19:00–22:00');
  await expect(g).toContainText('Poll: Book club');
  await expect(g).toContainText('09:00–11:00');
  await expect(g).toContainText('14:00–15:00');
  await expect(g).toContainText('Alex is busy');
  await expect(g).toContainText('Still free: 8–19'); // other people's hours don't take mine away
  // My and the others' busy squares don't cover the date.
  expect(await page.locator(`#dgrid [data-day="${day(5)}"]`).evaluate((c) => { const r = document.createRange(); r.selectNodeContents(c.querySelector('.n')); const n = r.getBoundingClientRect();
    return [...c.querySelectorAll('.bzm,.obm')].map((e) => e.getBoundingClientRect()).filter((b) => b.left < n.right && b.right > n.left && b.top < n.bottom && b.bottom > n.top).length; })).toBe(0);
  await shot(page, 'others');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});
