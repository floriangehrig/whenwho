// People tab: "Send invite" stands out for people who were never invited, on phones too (docs/features/people-and-contacts.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;

for (const [name, width] of [['phone', 375], ['desktop', 1280]]) {
  test(`send invite is prominent on ${name}`, async ({ browser, baseURL }) => {
    const owner = await browser.newContext({ viewport: { width, height: 812 } });
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner);
    await owner.addInitScript(() => localStorage.setItem('lang', JSON.stringify('de')));
    const headers = { origin: baseURL };
    const made = await owner.request.post('/api/polls', { headers, data: { title: 'E2E invite', kind: 'single', startDate: day(1), endDate: day(5) } });
    const { id } = await made.json();
    const add = await owner.request.post(`/api/polls/${id}/participants`, { headers, data: { people: [
      { name: 'Maximiliane Musterfrau', email: `max-${width}@example.com` }, { name: 'Bo', email: `bo-${width}@example.com` }] } });
    expect(add.ok(), await add.text()).toBe(true);

    const page = await owner.newPage(), errors = watchErrors(page);
    await page.goto(`/?p=${id}`);
    await page.locator('.atabs [data-atab="people"]').click();
    const nudge = page.locator('[data-pinvfresh]'), row = page.locator('[data-pinvite]');
    await expect(nudge).toBeVisible();
    if (SHOTS) {
      await page.screenshot({ path: `${SHOTS}/people-${name}.png` });
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.screenshot({ path: `${SHOTS}/people-${name}-dark.png` });
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
    }

    // The notice's button: full height; as wide as the notice on phones.
    const nb = await nudge.boundingBox(), box = await page.locator('.pnudge').first().boundingBox();
    expect(nb.height).toBeGreaterThanOrEqual(width < 560 ? 44 : 36);
    if (width < 560) expect(nb.width).toBeGreaterThan(box.width - 32);
    // Each uninvited row: highlighted, labelled where there is room, and nothing spills out of the page.
    await expect(row.first()).toHaveClass(/pinv/);
    const bg = (l) => l.evaluate((e) => getComputedStyle(e).backgroundColor);
    expect(await bg(row.first())).not.toBe(await bg(page.locator('[data-remind]').first())); // tinted, not a plain button
    await expect(row.first()).toHaveAccessibleName('Einladung senden');
    if (width < 560) await expect(row.first().locator('span')).toBeHidden(); else await expect(row.first().locator('span')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

    // Once invited, the row is back to the quiet resend icon and the notice names the one left.
    await row.first().click();
    await expect(page.locator('[data-pinvite].pinv')).toHaveCount(1);
    await expect(nudge).toHaveText('Einladung senden');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/people-${name}-one.png` });
    await nudge.click();
    await expect(nudge).toHaveCount(0);
    await expect(page.locator('[data-pinvite].pinv')).toHaveCount(0);
    expect(errors).toEqual([]);
    await owner.close();
  });
}
