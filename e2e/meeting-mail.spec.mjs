// Meetings tab: emailing the scheduled meetings is easy to find, on phones too (docs/features/meetings.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;

for (const [name, width] of [['phone', 375], ['desktop', 1280]]) {
  test(`emailing scheduled meetings is prominent on ${name}`, async ({ browser, baseURL }) => {
    const owner = await browser.newContext({ viewport: { width, height: 812 } });
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner);
    await owner.addInitScript(() => localStorage.setItem('lang', JSON.stringify('de')));
    const headers = { origin: baseURL };
    const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E meetings', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
    const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
    const guest = await browser.newContext();
    const ans = await guest.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers: { ...headers, 'cf-connecting-ip': `10.9.0.${width % 250}` },
      data: { name: 'Gina', email: `gina-${width}@example.com`, answers: {}, slots: {} } });
    expect(ans.ok(), await ans.text()).toBe(true);
    const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: { meetings: [
      { id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Abendessen mit dem gesamten Organisationsteam' },
      { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' }] } });
    expect(put.status(), await put.text()).toBe(200);

    const page = await owner.newPage(), errors = watchErrors(page);
    await page.goto(`/?p=${id}&tab=meetings`);
    const all = page.locator('[data-mailall]'), card = page.locator('[data-mtg="mtgA"]'), send = card.locator('.macts > [data-sendinvite]');
    await expect(card).toBeVisible();
    if (SHOTS) {
      await page.locator('#meetings').screenshot({ path: `${SHOTS}/meet-${name}.png` });
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.waitForTimeout(500);
      await page.locator('#meetings').screenshot({ path: `${SHOTS}/meet-${name}-dark.png` });
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    }

    // Email all: a filled, labelled button; as wide as the list on phones.
    await expect(all).toHaveClass(/primary/);
    await expect(all).toHaveText('Alle Termine mailen');
    const ab = await all.boundingBox(), lb = await page.locator('#mlist').boundingBox();
    expect(ab.height).toBeGreaterThanOrEqual(width < 560 ? 44 : 36);
    if (width < 560) expect(ab.width).toBeGreaterThan(lb.width - 40);
    // Each meeting not emailed yet has its own highlighted button, labelled where there is room.
    await expect(send).toBeVisible();
    await expect(send).toHaveAccessibleName('Einladung mailen');
    if (width < 560) await expect(send.locator('span')).toBeHidden(); else await expect(send.locator('span')).toBeVisible();
    const tb = await card.locator('.mtitle').boundingBox();
    if (width < 560) expect(tb.y).toBeGreaterThanOrEqual((await send.boundingBox()).y + 30); // clear of the title below
    const cb = await card.boundingBox(), sb = await send.boundingBox();
    expect(sb.x + sb.width).toBeLessThanOrEqual(cb.x + cb.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    // Sending it: the button leaves the card (⋯ has "again"), the other meeting keeps its own.
    page.on('dialog', (d) => d.accept());
    await send.click();
    await expect(send).toHaveCount(0);
    await expect(card.locator('.msent')).toBeVisible();
    await expect(page.locator('[data-mtg="mtgB"] .macts > [data-sendinvite]')).toBeVisible();
    if (SHOTS) await page.locator('#meetings').screenshot({ path: `${SHOTS}/meet-${name}-sent.png` });
    await all.click();
    await expect(page.locator('#mmdlg')).toBeVisible();
    expect(errors).toEqual([]);
    await owner.close();
    await guest.close();
  });
}
