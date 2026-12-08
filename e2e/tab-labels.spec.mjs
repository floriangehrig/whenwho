// The organiser's seven poll tabs (with Costs) fit on a phone in German, the longest language (docs/features/page-ux.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('poll tabs: German labels fit next to each other on a phone', async ({ browser, baseURL }) => {
  const owner = await browser.newContext({ hasTouch: true });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  await owner.addInitScript(() => localStorage.setItem('lang', '"de"'));
  const { id } = await (await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E tabs', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
  const page = await owner.newPage();
  for (const width of [360, 375, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?p=${id}&tab=answers`);
    await expect(page.locator('.atabs [data-atab="answers"]')).toHaveText('Zeiten');
    await expect(page.locator('.atabs [data-atab]')).toHaveCount(7); // + Costs
    const over = await page.locator('.atabs').evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(over, `tab bar at ${width} px`).toBeLessThanOrEqual(0);
  }
});
