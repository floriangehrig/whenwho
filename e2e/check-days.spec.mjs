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

async function open(browser, baseURL, { lang = 'en', width = 1100, height = 812, touch = false, dark = false, fail = false, answerMode = 'both' } = {}) {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  const add = await ctx.request.post('/api/me/calendars', { headers, data: { name: 'Work', url: 'https://example.com/work.ics' } });
  expect(add.ok(), await add.text()).toBeTruthy();
  const cal = (await (await ctx.request.get('/api/me/calendars')).json()).calendars[0];
  expect((await ctx.request.patch(`/api/me/calendars/${cal.id}`, { headers, data: { icon: '💼', color: '#db2777' } })).ok()).toBe(true);
  const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E check days', kind: 'single', startDate: day(2), endDate: day(26), answerMode, hourStart: 8, hourEnd: 22 } })).json();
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
// Drawing on the hour strip (8–22): from the middle of one hour to the middle of another, by way of the others.
const drag = async (page, ...hs) => { const b = await page.locator('#lkt').boundingBox(), x = (h) => b.x + (h - 8 + 0.5) * b.width / 14, y = b.y + b.height / 2;
  await page.mouse.move(x(hs[0]), y); await page.mouse.down(); for (const h of hs.slice(1)) await page.mouse.move(x(h), y, { steps: 4 }); await page.mouse.up(); };
const runs = (page) => page.locator('#lkt .lk-r').evaluateAll((l) => l.map((e) => e.className.slice(-1) + Math.round(parseFloat(e.style.left) * 0.14 + 8) + '-' + Math.round((parseFloat(e.style.left) + parseFloat(e.style.width)) * 0.14 + 8)));
const shot = (page, name) => process.env.SHOTS && page.waitForTimeout(700).then(() => page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }));

test('check days: shows what is on, never changes the answer, marks the day', async ({ browser, baseURL }) => {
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
  // The calendar's own colour and icon, on the rows and in the day bar (9:30 of 8–22 = 10.7 %).
  await expect(panel.locator('.lk-e').first()).toHaveCSS('border-left-color', 'rgb(219, 39, 119)');
  await expect(panel.locator('.lk-e').first().locator('.lk-i')).toHaveText('💼');
  await expect(panel.locator('.lk-tb i')).toHaveCount(2);
  expect(await panel.locator('.lk-tb i').first().evaluate((e) => e.style.left)).toBe('10.7%');
  await shot(page, 'desk');
  // One day at a time: another day replaces it.
  await cell(12).click();
  await expect(group(5)).toHaveCount(0);
  await expect(group(12)).toContainText('You have nothing on this day');
  await expect(cell(12)).toHaveCSS('box-shadow', /0px 0px 0px 2px/); // also with the mouse still over it
  await page.keyboard.press('Escape');
  await cell(7).click();
  await expect(group(7)).toContainText('All day');
  await expect(group(7)).toContainText('No free hours left');
  // Only looked: nothing marked, nothing to send. The popup doesn't cover its day and ends above Send.
  await expect(page.locator('#dgrid .day:is(.y,.i,.m,.part)')).toHaveCount(0);
  await expect(page.locator('#saveBtn')).toBeDisabled();
  await expect.poll(() => page.evaluate(() => document.querySelector('.dpanel.look').getBoundingClientRect().bottom - document.getElementById('savebar').getBoundingClientRect().top)).toBeLessThanOrEqual(0);
  const pb = await panel.boundingBox(), cb = await cell(7).boundingBox();
  expect(pb.x >= cb.x + cb.width || pb.x + pb.width <= cb.x).toBe(true);

  // No free hours: Free time is off, the whole day still works, undo in the popup takes it back.
  await expect(panel.locator('[data-lookfill="free"]')).toBeDisabled();
  await panel.locator('[data-lookbrush="i"]').click();
  await expect(look).toHaveAttribute('aria-pressed', 'true'); // a colour in the popup doesn't end Check days
  await panel.locator('[data-lookfill="all"]').click();
  await expect(cell(7)).toHaveClass(/\bi\b/);
  expect(await runs(page)).toEqual(['i8-22']);
  await expect(page.locator('#saveBtn')).toBeEnabled();
  await panel.locator('[data-hist="ans:-1"]').click();
  await expect(page.locator('#dgrid .day.i')).toHaveCount(0);
  await expect(panel).toBeVisible();

  // Drawing hours: busy ones are hatched, a drag fills (back = shrinks), a tap sets one hour and clears it again.
  await cell(5).click();
  expect(await panel.locator('#lkt .b').evaluateAll((l) => l.map((e) => +e.dataset.lkh))).toEqual([9, 10, 18, 19]);
  await panel.locator('[data-lookbrush="y"]').click();
  await drag(page, 11, 20, 17);
  expect(await runs(page)).toEqual(['y11-18']);
  await expect(panel.locator('.lk-r')).toHaveText('11–18');
  await expect(cell(5)).toHaveClass(/\bpart\b/);
  await panel.locator('[data-lookbrush="i"]').click();
  await drag(page, 8);
  expect(await runs(page)).toEqual(['i8-9', 'y11-18']);
  await drag(page, 8);
  expect(await runs(page)).toEqual(['y11-18']);
  await panel.locator('[data-lookfill="free"]').click();
  expect(await runs(page)).toEqual(['i8-9', 'i11-18', 'i20-22']);
  await panel.locator('[data-lookbrush="x"]').click();
  await drag(page, 21, 14);
  expect(await runs(page)).toEqual(['i8-9', 'i11-14']);
  await shot(page, 'desk-drawn');
  // By keyboard: arrows move, Enter marks and the focus stays.
  await panel.locator('[data-lookbrush="m"]').click();
  await panel.locator('[data-lkh="8"]').focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('Enter');
  expect(await runs(page)).toEqual(['i8-9', 'm9-10', 'i11-14']);
  await expect(panel.locator('[data-lkh="9"]')).toBeFocused();
  await panel.locator('[data-lookfill="all"]').click();
  await expect(cell(5)).toHaveClass(/\bm\b/);
  await panel.locator('[data-lookbrush="x"]').click();
  await panel.locator('[data-lookfill="all"]').click();
  await expect(cell(5)).not.toHaveClass(/\bm\b/);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);

  // The same day again closes it; a colour ends Check days and paints again.
  await cell(14).click();
  await expect(group(14)).toBeVisible();
  await cell(14).click();
  await expect(panel).toHaveCount(0);
  await page.locator('.brush [data-brush="y"]').click();
  await expect(look).toHaveAttribute('aria-pressed', 'false');
  await cell(5).click();
  await expect(cell(5)).toHaveClass(/\by\b/);
  await expect(panel).toHaveCount(0);

  // Hours view: the day's name and its hours pick the day, no hour gets marked.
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
    // The colour bar with the eye stays one row, undo sits next to "Deine Tage".
    const rows = await page.evaluate(() => new Set([...document.querySelector('.tbar').children].filter((e) => e.offsetWidth && e.matches('.seg')).map((e) => Math.round(e.getBoundingClientRect().top))).size);
    expect(rows).toBe(1);
    await look.tap();
    await shot(page, `on-${width}`);
    await cell(20).tap(); // low on the screen: the sheet opens under the finger
    await expect(panel).toBeVisible();
    await page.waitForTimeout(700);
    await expect(page.locator('#dgrid .day:is(.y,.i,.m)')).toHaveCount(0);
    await cell(7).tap();
    await cell(5).tap();
    await expect(group(5)).toContainText('Noch frei: 8–9, 11–18, 20–22 Uhr');
    await page.waitForTimeout(500);
    // Every day stays above the sheet, nothing is cut off sideways, the answer buttons stay in the sheet.
    const m = await page.evaluate(() => { const p = document.querySelector('.dpanel.look').getBoundingClientRect(), days = [...document.querySelectorAll('#dgrid [data-day]')].map((e) => e.getBoundingClientRect());
      return { page: document.documentElement.scrollWidth, top: p.top, low: Math.max(...days.map((r) => r.bottom)), high: Math.min(...days.map((r) => r.top)), mark: document.querySelector('.lk-x').getBoundingClientRect().bottom,
        cut: [...document.querySelectorAll('.look h3,.lk-f,.lk-e .tm,.lk-ah>*,.lk-c button,.lk-r,.sech')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.textContent) }; });
    await shot(page, `sheet-${width}`);
    expect(m.page).toBeLessThanOrEqual(width);
    expect(m.cut).toEqual([]);
    expect(m.mark).toBeLessThanOrEqual(812);
    expect(m.high).toBeGreaterThanOrEqual(48);
    expect(m.low).toBeLessThanOrEqual(m.top);
    // A finger draws hours, also when it slips far down: the sheet stays and the page doesn't scroll.
    const cdp = await ctx.newCDPSession(page), sb = await panel.locator('#lkt').boundingBox(), y0 = await page.evaluate(() => scrollY);
    const pt = (h, dy) => [{ x: sb.x + (h - 7.5) * sb.width / 14, y: sb.y + 10 + dy }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(11, 0) });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(11 + i, i * 8) });
    await expect.poll(() => runs(page)).toEqual(['y11-18']); // drawn while the finger moves
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await runs(page)).toEqual(['y11-18']);
    expect(await page.evaluate(() => scrollY)).toBe(y0);
    await panel.locator('[data-lookbrush="i"]').tap();
    await panel.locator('[data-lkh="20"]').tap();
    await panel.locator('[data-lkh="21"]').tap();
    expect(await runs(page)).toEqual(['y11-18', 'i20-22']);
    expect(await panel.locator('.lk-r').evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).length)).toBe(0);
    await expect(page.locator('#dgrid .day.part')).toHaveCount(1);
    // The busy square doesn't cover the day's bar.
    expect(await cell(5).evaluate((c) => c.querySelector('.bzm').getBoundingClientRect().top - c.querySelector('.ratio').getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0);
    await shot(page, `marked-${width}`);
    // The sheet closes with a swipe down on its header.
    const hb = await panel.locator('.dp-h').boundingBox(), at0 = (y) => [{ x: hb.x + 60, y }];
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at0(hb.y + 20) });
    for (let d = 20; d <= 260; d += 40) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at0(hb.y + 20 + d) });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(panel).toHaveCount(0);
    await shot(page, `after-${width}`);
    await expect(page.locator('#saveBtn')).toBeEnabled();
    expect(errs, errs.join('\n')).toEqual([]);
    await ctx.close();
  });
}

test('check days: a poll for whole days has four buttons instead of the hour strip', async ({ browser, baseURL }) => {
  const { ctx, page, errs, look, panel, cell, group } = await open(browser, baseURL, { answerMode: 'days', lang: 'de', width: 360, touch: true });
  await look.tap();
  await cell(5).tap();
  await expect(group(5)).toContainText('Quarterly planning');
  await expect(panel.locator('#lkt')).toHaveCount(0);
  await expect(panel.locator('[data-lookmark="x"]')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(450); // the sheet ignores the click that opened it
  await panel.locator('[data-lookmark="i"]').tap();
  await expect(cell(5)).toHaveClass(/\bi\b/);
  await expect(panel.locator('[data-lookmark="i"]')).toHaveAttribute('aria-pressed', 'true');
  await shot(page, 'days');
  await panel.locator('[data-hist="ans:-1"]').tap();
  await expect(page.locator('#dgrid .day.i')).toHaveCount(0);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

test('check days: a calendar that fails to load is not shown as free', async ({ browser, baseURL }) => {
  const { ctx, look, cell, group } = await open(browser, baseURL, { fail: true });
  await look.click();
  await cell(5).click();
  await expect(group(5)).toContainText('Not all calendars could be loaded');
  await expect(group(5)).not.toContainText('nothing on this day');
  await expect(group(5).locator('[data-lookfill="free"]')).toBeDisabled(); // unknown isn't free
  await ctx.close();
});

test('check days: other polls by name, other people only as busy', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL }, ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  expect((await ctx.request.patch('/api/me', { headers, data: { busyPolls: true } })).ok()).toBe(true);
  const make = async (data) => (await (await ctx.request.post('/api/polls', { headers, data: { kind: 'single', answerMode: 'both', hourStart: 8, hourEnd: 22, startDate: day(2), endDate: day(26), ...data } })).json()).id;
  const other = await make({ title: 'Book club', icon: '📚' }), id = await make({ title: 'E2E others' });
  const iid = (await (await ctx.request.get(`/api/polls/${other}`)).json()).instance.id;
  const put = await ctx.request.post(`/api/polls/${other}/instances/${iid}/responses`, { headers, data: { name: 'Cleo', entries: { [day(5)]: { y: [19, 20], i: [21], m: [] } } } });
  expect(put.ok(), await put.text()).toBe(true);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.route(`**/api/polls/${id}`, async (r) => { const res = await r.fetch(), j = await res.json(); j.busy = [{ pid: 'p1', name: 'Alex', hours: { [day(5)]: [9, 10, 14] }, updatedAt: new Date().toISOString() }]; await r.fulfill({ response: res, json: j }); });
  await page.goto(`/?p=${id}`);
  await page.locator('[data-look]').tap();
  await page.locator(`#dgrid [data-day="${day(5)}"]`).tap();
  const g = page.locator(`[data-lkd="${day(5)}"]`);
  // My answer there, in its colour: available 19–21, if needed 21–22.
  const mine = g.locator('.lk-e', { hasText: 'Book club' });
  await expect(mine).toHaveCount(2);
  await expect(mine.nth(0)).toContainText('19:00–21:00');
  await expect(mine.nth(0)).toContainText('Available');
  await expect(mine.nth(0)).toHaveCSS('border-left-color', 'rgb(18, 161, 80)');
  await expect(mine.nth(1)).toContainText('21:00–22:00');
  await expect(mine.nth(1)).toHaveCSS('border-left-color', 'rgb(59, 169, 160)');
  await expect(mine.nth(0).locator('.lk-i')).toHaveText('📚');
  await expect(g).toContainText('09:00–11:00');
  await expect(g).toContainText('14:00–15:00');
  await expect(g.locator('.lk-e.oth').first()).toContainText('Alex');
  await expect(g).toContainText('Still free: 8–19'); // other people's hours don't take mine away
  // My and the others' busy squares don't cover the date.
  expect(await page.locator(`#dgrid [data-day="${day(5)}"]`).evaluate((c) => { const r = document.createRange(); r.selectNodeContents(c.querySelector('.n')); const n = r.getBoundingClientRect();
    return [...c.querySelectorAll('.bzm,.obm')].map((e) => e.getBoundingClientRect()).filter((b) => b.left < n.right && b.right > n.left && b.top < n.bottom && b.bottom > n.top).length; })).toBe(0);
  await shot(page, 'others');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// Two polls with the same evening: this one, and Volleyball where I'm available 19–22 (and Book club, if needed 20–23).
async function twoPolls(browser, baseURL, { lang = 'en', width = 1100, height = 812, touch = false, view = 'compact', answerMode = 'both' } = {}) {
  const headers = { origin: baseURL }, ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  await ctx.request.patch('/api/me', { headers, data: { busyPolls: true } });
  const make = async (title, icon, data) => { const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title, icon, kind: 'single', answerMode: 'both', hourStart: 18, hourEnd: 24, startDate: day(2), endDate: day(26), ...data } })).json();
    return { id, iid: (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id }; };
  const vol = await make('Volleyball', '🏐', {}), club = await make('Book club', '📚', {}), here = await make('E2E overlap', '', { answerMode });
  const put = (p, entries) => ctx.request.post(`/api/polls/${p.id}/instances/${p.iid}/responses`, { headers, data: { name: 'Cleo', entries } });
  expect((await put(vol, { [day(5)]: { y: [19, 20, 21] }, [day(6)]: 'y' })).ok()).toBe(true);
  expect((await put(club, { [day(5)]: { i: [20, 21, 22] } })).ok()).toBe(true);
  await ctx.addInitScript(([l, v]) => { localStorage.setItem('lang', JSON.stringify(l)); localStorage.getItem('lookView') || localStorage.setItem('lookView', JSON.stringify(v)); }, [lang, view]);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${here.id}`);
  await page.locator('[data-look]').click();
  const mine = async (p) => { const d = await (await ctx.request.get(`/api/polls/${p.id}`)).json(); const en = (await (await ctx.request.get(`/api/polls/${p.id}/responses/${d.me.responseId}`)).json()).entries;
    return Object.fromEntries(Object.entries(en).map(([k, v]) => [k, typeof v === 'string' ? v : Object.fromEntries(Object.entries(v).filter(([, h]) => h.length))])); }; // without empty lists
  return { ctx, page, errs, vol, club, mine, panel: page.locator('#body .dpanel.look'), cell: (n) => page.locator(`#dgrid [data-day="${day(n)}"]`) };
}
// In the hour view, the strip stands upright (18–24).
const dragV = async (page, a, b) => { const r = await page.locator('#lkt').boundingBox(), y = (h) => r.y + (h - 18 + 0.5) * r.height / 6, x = r.x + r.width / 2;
  await page.mouse.move(x, y(a)); await page.mouse.down(); await page.mouse.move(x, y(b), { steps: 5 }); await page.mouse.up(); };

test('check days: the eye comes first, icon only; hour view draws like the strip and is remembered', async ({ browser, baseURL }) => {
  const { ctx, page, errs, panel, cell } = await twoPolls(browser, baseURL);
  expect(await page.locator('.brush').evaluate((e) => [e.children[0].matches('.eye'), e.children[1].matches('.asep'), e.children[0].textContent.trim()])).toEqual([true, true, '']);
  await cell(5).click();
  await expect(panel.locator('.lk-hs')).toHaveCount(0);
  await panel.locator('[data-lookview]').click();
  await expect(panel.locator('.lk-hb .lk-he')).toHaveCount(2);
  await dragV(page, 19, 21);
  await expect(panel.locator('.lk-r')).toHaveText('19–22');
  await expect(cell(5)).toHaveClass(/\bpart\b/);
  await panel.locator('[data-lkh="19"]').focus();
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter');
  await expect(panel.locator('.lk-r')).toHaveText(['19–20', '21–22']);
  // An event sits beside its hours.
  const top = (sel) => panel.locator(sel).first().evaluate((e) => Math.round(e.getBoundingClientRect().top));
  expect(Math.abs(await top('.lk-he') - await top('[data-lkh="19"]'))).toBeLessThanOrEqual(1);
  await shot(page, 'hour-desk');
  page.once('dialog', (d) => d.accept());
  await page.reload();
  await page.locator('[data-look]').click();
  await cell(6).click();
  await expect(panel.locator('.lk-hs')).toBeVisible();
  await panel.locator('[data-lookview]').click();
  await expect(panel.locator('.lk-hs')).toHaveCount(0);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

for (const view of ['compact', 'hours']) test(`same time in another poll (${view}): asks, changes only the shared hours, on Send, with undo`, async ({ browser, baseURL }) => {
  const { ctx, page, errs, vol, club, mine, panel, cell } = await twoPolls(browser, baseURL, { view });
  await cell(5).click();
  await expect(panel.locator('.lk-o')).toHaveCount(0); // nothing marked here yet
  await panel.locator('[data-lkh="21"]').click(); await panel.locator('[data-lkh="22"]').click();
  const row = (n) => panel.locator('.lk-or', { hasText: n });
  await expect(row('Volleyball')).toContainText('21–22');
  await expect(row('Book club')).toContainText('21–23');
  await expect(row('Book club').locator('.on')).toHaveText('If needed');
  // Send moves below a tall popup instead of covering it.
  expect(await page.evaluate(() => document.querySelector('.calsec').getBoundingClientRect().bottom - document.querySelector('.dpanel.look').getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(-1);
  await row('Volleyball').locator('[data-lkov="m"]').click();
  await row('Book club').locator('[data-lkov="x"]').click();
  await expect(row('Volleyball').locator('.on')).toHaveText('Maybe');
  await expect(panel).toContainText('Still free: 18–19, 21–24');
  await shot(page, `overlap-${view}`);
  // Undo takes back one choice at a time; clearing the hour here drops the question.
  await panel.locator('[data-hist="ans:-1"]').click();
  await expect(row('Book club').locator('.on')).toHaveText('If needed');
  await expect(row('Volleyball').locator('.on')).toHaveText('Maybe');
  await panel.locator('[data-lkh="21"]').click();
  await expect(row('Volleyball')).toHaveCount(0);
  await panel.locator('[data-lkh="21"]').click();
  await expect(row('Volleyball').locator('.on')).toHaveText('Maybe');
  expect(await mine(vol)).toEqual({ [day(5)]: { y: [19, 20, 21] }, [day(6)]: 'y' }); // not before Send
  await page.locator('#saveBtn').click();
  await expect(page.locator('.toast')).toContainText('Also changed in Volleyball');
  expect(await mine(vol)).toEqual({ [day(5)]: { y: [19, 20], m: [21] }, [day(6)]: 'y' });
  expect(await mine(club)).toEqual({ [day(5)]: { i: [20, 21, 22] } });
  await expect(row('Volleyball')).toHaveCount(0);
  await expect(row('Book club')).toHaveCount(1);
  await expect(page.locator('#saveBtn')).toBeDisabled();
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

test('same time in another poll: a failed change stays unsent and can be sent again', async ({ browser, baseURL }) => {
  const { ctx, page, vol, mine, panel, cell } = await twoPolls(browser, baseURL);
  await cell(6).click();
  await panel.locator('[data-lkh="20"]').click();
  await panel.locator('[data-lkov="x"]').click();
  await page.route('**/api/me/poll-busy', (r) => (r.request().method() === 'PATCH' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"nope"}' }) : r.continue()));
  await page.locator('#saveBtn').click();
  await expect(page.locator('.toast')).toContainText('Not changed in Volleyball');
  await expect(page.locator('#saveBtn')).toBeEnabled();
  await page.unroute('**/api/me/poll-busy');
  await page.locator('#saveBtn').click();
  await expect(page.locator('.toast')).toContainText('Also changed in Volleyball');
  expect((await mine(vol))[day(6)]).toEqual({ y: [18, 19, 21, 22, 23] });
  await ctx.close();
});

for (const [view, width, height, answerMode] of [['hours', 360, 740, 'both'], ['compact', 375, 667, 'both'], ['hours', 360, 740, 'days']]) test(`same time in another poll on a phone (de, ${view}, ${answerMode}, ${width}px)`, async ({ browser, baseURL }) => {
  const { ctx, page, errs, panel, cell } = await twoPolls(browser, baseURL, { lang: 'de', width, height, touch: true, view, answerMode });
  await cell(5).tap();
  await page.waitForTimeout(500);
  if (answerMode === 'days') await panel.locator('[data-lookmark="y"]').tap(); else { await panel.locator('[data-lkh="20"]').tap(); await panel.locator('[data-lkh="21"]').tap(); }
  await expect(panel.locator('.lk-or')).toHaveCount(2);
  await page.waitForTimeout(700);
  const m = await page.evaluate(() => { const p = document.querySelector('.dpanel.look'), r = p.getBoundingClientRect(), d = document.querySelector('#dgrid .lk').getBoundingClientRect();
    return { page: document.documentElement.scrollWidth, top: r.top, day: [d.top, d.bottom], wide: p.scrollWidth - p.clientWidth, cut: [...p.querySelectorAll('h3,.lk-f,.lk-ah>*,.lk-c button,.lk-hh span,.lk-r,.lk-o>*,.lk-or b')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent) }; });
  await shot(page, `overlap-phone-${view}-${answerMode}`);
  expect(m.page).toBeLessThanOrEqual(width);
  expect(m.wide).toBe(0);
  expect(m.cut).toEqual([]);
  expect(m.day[0]).toBeGreaterThanOrEqual(48); // the picked day stays between the app bar and the sheet
  expect(m.day[1]).toBeLessThanOrEqual(m.top);
  await panel.locator('[data-lkov="m"]').last().scrollIntoViewIfNeeded();
  await panel.locator('[data-lkov="m"]').last().tap();
  await expect(panel.locator('.lk-or').last().locator('.on')).toHaveText('Vielleicht');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// The line under the calendar and its Review list: all polls, one poll, single days.
for (const [lang, width, touch] of [['en', 1100, false], ['de', 360, true]]) test(`all overlaps at once: line, Review with three levels, undo, Send (${lang}, ${width}px)`, async ({ browser, baseURL }) => {
  const { ctx, page, errs, vol, club, mine } = await twoPolls(browser, baseURL, { lang, width, height: touch ? 740 : 812, touch });
  const T = lang === 'de' ? { line: '2 Tage sind auch in anderen Umfragen', some: '1 von 2 Tagen ändern sich', all: '2 von 2 Tagen ändern sich', sent: 'Auch geändert in' } : { line: '2 days are also in other polls', some: '1 of 2 days will change', all: '2 of 2 days will change', sent: 'Also changed in' };
  const line = page.locator('.ovline'), dlg = page.locator('#ovdlg'), set = (at, to) => dlg.locator(`[data-ovset="${at}=${to}"]`), on = (at) => dlg.locator(`.on[data-ovset^="${at}="]`);
  await expect(line).toHaveCount(0);
  await page.locator('.brush [data-brush="y"]').click(); // no eye needed
  for (const n of [5, 6, 9]) await page.locator(`#dgrid [data-day="${day(n)}"]`).click();
  await expect(line).toContainText(T.line);
  await expect(line).toContainText('Volleyball');
  await shot(page, `line-${width}`);
  // The chat button floats at the right edge: never over Review, however far the page is scrolled.
  expect(await page.evaluate(async () => { const b = document.querySelector('.ovline button'), c = document.querySelector('.chatdock'); let hit = 0;
    for (let y = 0; y <= document.documentElement.scrollHeight; y += 40) { scrollTo(0, y); await new Promise(requestAnimationFrame); const r = b.getBoundingClientRect(), q = c && c.getBoundingClientRect();
      if (q && q.width && r.left < q.right && r.right > q.left && r.top < q.bottom && r.bottom > q.top) hit++; } return hit; })).toBe(0);
  await line.locator('button').click();
  await expect(dlg.locator('.ov-p')).toHaveCount(2);
  await expect(dlg.locator('.ov-w.dy')).toHaveCount(0);
  await expect(on('\\*')).toHaveAttribute('data-ovset', '*=k');
  await expect(dlg.locator('[data-hist]')).toBeDisabled(); // the marks from before aren't undone in here
  // All, then one day differently: neither the poll nor All is lit.
  await set('*', 'm').click();
  await expect(dlg.locator('.on')).toHaveCount(3);
  await dlg.locator(`[data-ovfold="${vol.id}"]`).click();
  const k = `${vol.iid}|${day(6)}`;
  await set(k, 'x').click();
  await expect(set('*', 'm')).not.toHaveClass(/on/);
  await expect(set(vol.id, 'm')).not.toHaveClass(/on/);
  await expect(set(club.id, 'm')).toHaveClass(/on/);
  await set(club.id, 'k').click(); // one poll
  await page.waitForTimeout(500);
  await shot(page, `review-${width}`);
  const m = await page.evaluate(() => { const d = document.getElementById('ovdlg'), r = d.getBoundingClientRect(); return { page: document.documentElement.scrollWidth, low: r.bottom, h: innerHeight,
    cut: [...d.querySelectorAll('h2,.ov-x,.seg,.seg button,.dlg-f *')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().right > r.right).map((e) => e.textContent),
    tall: [...d.querySelectorAll('.seg')].filter((e) => e.offsetHeight > 42).length }; });
  expect(m.page).toBeLessThanOrEqual(width); expect(m.low).toBeLessThanOrEqual(m.h); expect(m.cut).toEqual([]); expect(m.tall).toBe(0);
  // Undo step by step, a whole batch at once; it stops where the list was opened.
  const undo = dlg.locator('[data-hist]');
  await undo.click(); await expect(set(club.id, 'm')).toHaveClass(/on/);
  await undo.click(); await expect(set('*', 'm')).toHaveClass(/on/);
  await undo.click(); await expect(set('*', 'k')).toHaveClass(/on/);
  await expect(undo).toBeDisabled();
  await set(k, 'x').click();
  await dlg.locator('.dlg-f [data-ovclose]').click();
  await expect(dlg).not.toBeVisible();
  await expect(line).toContainText(T.some);
  await line.locator('button').click();
  await set(club.id, 'm').click();
  await page.keyboard.press('Escape');
  await expect(line).toContainText(T.all);
  await page.locator('[data-busytoggle]').click(); // hiding busy times doesn't drop the choice
  await expect(line).toContainText(T.all);
  await page.locator('#saveBtn').click();
  await expect(page.locator('.toast')).toContainText(T.sent);
  expect(await mine(vol)).toEqual({ [day(5)]: { y: [19, 20, 21] } });
  expect(await mine(club)).toEqual({ [day(5)]: { m: [20, 21, 22] } });
  await expect(line).toContainText(lang === 'de' ? '1 Tag ist auch' : '1 day is also'); // Volleyball on the 5th was kept
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});
