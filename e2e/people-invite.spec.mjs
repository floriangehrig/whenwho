// People tab: its buttons share one compact row, "Send invite" included (docs/features/people-and-contacts.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;

for (const [width, lang] of [[375, 'de'], [360, 'de'], [375, 'en'], [600, 'de'], [768, 'de'], [1280, 'de']]) {
  const phone = width < 720, name = `${width}-${lang}`;
  test(`people buttons sit in one row (${name})`, async ({ browser, baseURL }) => {
    const owner = await browser.newContext({ viewport: { width, height: 812 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner);
    await owner.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const headers = { origin: baseURL };
    const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E invite', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
    const people = [{ name: 'Maximiliane Musterfrau', email: `max-${name}@example.com` }, ...Array.from({ length: 11 }, (_, i) => ({ name: `Bo ${i}`, email: `bo${i}-${name}@example.com` }))];
    const add = await owner.request.post(`/api/polls/${id}/participants`, { headers, data: { people } });
    expect(add.ok(), await add.text()).toBe(true);

    const page = await owner.newPage(), errors = watchErrors(page);
    const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/people-${name}${n}.png` }); };
    // Every visible control of the bar is centred on one line, and nothing is clipped or spills out.
    const oneRow = async () => {
      const r = await page.locator('#parts .ptools').evaluate((e, min) => {
        const vis = [...e.querySelectorAll('.btn,.psall>input,.pcnt,.pcnt1,.psall>span:not(.pcounts)')].filter((x) => x.getClientRects().length);
        const mids = vis.map((x) => { const b = x.getBoundingClientRect(); return b.y + b.height / 2; });
        return { spread: Math.max(...mids) - Math.min(...mids), clipped: vis.filter((x) => x.matches('.btn') && x.scrollWidth > x.clientWidth + 1).length,
          overlaps: vis.slice(1).filter((x, i) => x.getBoundingClientRect().left < vis[i].getBoundingClientRect().right - 1).length,
          over: Math.max(...vis.map((x) => x.getBoundingClientRect().right)) - e.getBoundingClientRect().right,
          small: vis.filter((x) => x.matches('.btn') && x.getBoundingClientRect().height < min).length };
      }, phone ? 36 : 28);
      expect(r.spread).toBeLessThanOrEqual(2);
      expect(r.clipped).toBe(0);
      expect(r.overlaps).toBe(0);
      expect(r.over).toBeLessThanOrEqual(1);
      expect(r.small).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    };
    await page.goto(`/?p=${id}`);
    await page.locator('.atabs [data-atab="people"]').click();
    const all = page.locator('[data-pinvfresh]'), row = page.locator('[data-pinvite]');
    await expect(all).toBeVisible();
    await page.waitForTimeout(SHOTS ? 500 : 0);
    await shot('');
    if (SHOTS) {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
      await page.waitForTimeout(500);
      await shot('-dark');
      await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; });
      await page.waitForTimeout(500);
    }

    // Send invites, Add people and Remind share the bar; the labelled, filled one is Send invites.
    await expect(page.locator('#parts .ptools [data-pinvfresh]')).toHaveText(lang === 'de' ? '12 einladen' : 'Invite 12');
    await expect(all).toHaveClass(/primary/);
    await expect(page.locator('#parts .pn-inv')).toHaveCount(0);
    await expect(page.locator('#parts [data-remind]')).toHaveAccessibleName(lang === 'de' ? 'Erinnern' : 'Remind');
    await expect(page.locator('#parts [data-paddopen]')).toHaveAccessibleName(lang === 'de' ? 'Personen hinzufügen' : 'Add people');
    await oneRow();

    // Each uninvited row: highlighted, labelled where there is room.
    await expect(row.first()).toHaveAccessibleName(lang === 'de' ? 'Einladung senden' : 'Send invite');
    await expect(row.first()).toHaveClass(/pinv/);
    if (width < 560) await expect(row.first().locator('span')).toBeHidden(); else await expect(row.first().locator('span')).toBeVisible();

    // Selecting people swaps the buttons, still in one row.
    await page.locator('[data-pselall]').check();
    await expect(page.locator('[data-pmailsel]')).toBeVisible();
    await oneRow();
    await shot('-sel');
    await page.locator('[data-pselnone]').click();

    // One invited from its row, the others from the bar; then the bar's button goes and the rest still fits one row.
    await row.first().click();
    await expect(all).toHaveText(lang === 'de' ? '11 einladen' : 'Invite 11');
    await all.click();
    await expect(all).toHaveCount(0);
    await expect(page.locator('[data-pinvite].pinv')).toHaveCount(0);
    await oneRow();
    await shot('-after');
    expect(errors).toEqual([]);
    await owner.close();
  });
}
