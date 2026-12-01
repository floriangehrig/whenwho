// Meetings tab: emailing the scheduled meetings is easy to find and stays compact, on touch phones too (docs/features/meetings.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;
const L = { de: { all: 'Alle mailen', one: 'Einladung mailen' }, en: { all: 'Email all', one: 'Email invite' } };

for (const [width, lang] of [[375, 'de'], [360, 'de'], [375, 'en'], [1280, 'de']]) {
  const phone = width < 560, name = `${width}-${lang}`;
  test(`emailing scheduled meetings is easy to find and compact (${name})`, async ({ browser, baseURL }) => {
    const owner = await browser.newContext({ viewport: { width, height: 812 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner);
    await owner.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const headers = { origin: baseURL };
    const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E meetings', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
    const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
    const guest = await browser.newContext();
    const ans = await guest.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers: { ...headers, 'cf-connecting-ip': `10.9.${lang === 'de' ? 1 : 2}.${width % 250}` },
      data: { name: 'Gina', email: `gina-${name}@example.com`, answers: {}, slots: {} } });
    expect(ans.ok(), await ans.text()).toBe(true);
    const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: { meetings: [
      { id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Abendessen mit dem gesamten Organisationsteam', location: 'Gasthaus Zum Goldenen Hirschen, Hauptstraße 12' },
      { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' },
      { id: 'mtgC', date: day(4), start: 10, end: 11, participants: 'all', title: 'Brunch', proposed: true }] } });
    expect(put.status(), await put.text()).toBe(200);

    const page = await owner.newPage(), errors = watchErrors(page);
    const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/meet-${name}${n}.png` }); };
    await page.goto(`/?p=${id}&tab=meetings`);
    const all = page.locator('[data-mailall]'), card = page.locator('[data-mtg="mtgA"]'), send = card.locator('.mcd-a .macts > [data-sendinvite]');
    await expect(card).toBeVisible();
    await page.locator('#ms_sched').evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 70));
    await shot('');
    if (SHOTS) {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.waitForTimeout(500);
      await shot('-dark');
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await page.waitForTimeout(500);
    }
    const noSpill = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const fits = (l) => l.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll('span')].every((s) => s.getClientRects().length <= 1));
    const mid = async (l) => { const b = await l.boundingBox(); return b.y + b.height / 2; };

    // Email all: a filled, labelled pill on the same row as "Scheduled"; the calendar icons sit in the In your calendar section.
    await expect(all).toHaveClass(/primary/);
    await expect(all).toHaveText(L[lang].all);
    await expect(all.locator('span')).toBeVisible();
    expect(await fits(all)).toBe(true);
    expect(Math.abs(await mid(all) - await mid(page.locator('#ms_sched h2')))).toBeLessThan(8);
    expect((await all.boundingBox()).height).toBeLessThanOrEqual(40);
    await page.locator('#ms_cal > .hsc-h h2').click();
    await expect(page.locator('#ms_cal .mcal')).toBeVisible();
    // Each meeting not emailed yet: an icon like its neighbours (chat, edit, ⋯), named for screen readers and on hover.
    await expect(send).toBeVisible();
    await expect(send).toHaveText('');
    await expect(send).toHaveAttribute('aria-label', L[lang].one);
    await expect(send).toHaveAttribute('title', L[lang].one);
    const colour = (l) => l.evaluate((e) => getComputedStyle(e).color), edit = card.locator('.mcd-a [data-mdesc]');
    expect(await colour(send)).toBe(await colour(edit));
    expect(Math.abs(await mid(send) - await mid(edit))).toBeLessThan(2);
    expect((await send.boundingBox()).width).toBe((await edit.boundingBox()).width);
    if (phone) expect((await send.boundingBox()).height).toBeGreaterThanOrEqual(32);
    const cb = await card.boundingBox(), sb = await send.boundingBox();
    expect(sb.x + sb.width).toBeLessThanOrEqual(cb.x + cb.width);
    await noSpill();

    // Closed rows: title above the time; the ⓘ tip stays inside the screen.
    expect(await mid(page.locator('[data-mtg="mtgB"] .mtitle'))).toBeLessThan((await page.locator('[data-mtg="mtgB"] .tm').boundingBox()).y);
    await page.locator('#ms_cal .mlegend').click();
    await page.waitForTimeout(250);
    const tb = await page.locator('#ms_cal .mlegend .tipb').boundingBox();
    expect(tb.x).toBeGreaterThanOrEqual(0); expect(tb.x + tb.width).toBeLessThanOrEqual(width);
    await page.evaluate(() => document.activeElement.blur());

    // The "Meeting set" bar: its buttons share a row.
    if (phone) await page.locator('.vadm-m > summary').first().click();
    await page.locator('[data-mconfirm="mtgC"]:visible').first().click();
    const bar = page.locator('.tellbar');
    await expect(bar).toBeVisible();
    await bar.evaluate((e) => window.scrollTo(0, e.getBoundingClientRect().top + window.scrollY - 90));
    await shot('-tell');
    expect(Math.abs(await mid(bar.locator('[data-tellmail]')) - await mid(bar.locator('[data-tellshare]')))).toBeLessThan(2);
    await expect(all).not.toHaveClass(/primary/);
    await noSpill();
    await bar.locator('[data-tellx]').click();

    // Email all popup: one row of buttons at the bottom.
    await all.click();
    await expect(page.locator('#mmdlg')).toBeVisible();
    await expect(page.locator('#mm_list')).toContainText('Gina');
    await shot('-popup');
    const ys = await page.locator('.mm-foot .btn').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); return r.y + r.height / 2; }));
    expect(ys.length).toBe(3);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(2);
    for (const b of await page.locator('.mm-foot .btn').all()) expect(await fits(b)).toBe(true);
    await page.locator('.mm-foot [data-mmclose]').click();

    // Sending it: the button leaves the card (⋯ has "again"), the other meeting keeps its own.
    page.on('dialog', (d) => d.accept());
    await send.click();
    await expect(card.locator('.msent')).toBeVisible();
    await expect(send).toHaveCount(0);
    await page.locator('[data-mcd="mtgB"]').click();
    await expect(page.locator('[data-mtg="mtgB"] .mcd-a .macts > [data-sendinvite]')).toBeVisible();
    await shot('-sent');
    expect(errors).toEqual([]);
    await owner.close();
    await guest.close();
  });
}
