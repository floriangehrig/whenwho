// The organiser's poll tabs fit on a phone in German, the longest language: past 5 content tabs the rest fold into More,
// Settings is the gear (docs/features/poll-tabs.md).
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
    await expect(page.locator('.atabs')).toHaveAttribute('data-tabs', 'answers,meetings,questions,lists,costs,docs,people,settings');
    await expect(page.locator('.atabs > button:visible')).toHaveCount(5); // 4 tabs + the gear
    await expect(page.locator('.atabs .amore > summary')).toHaveText('Mehr');
    const over = await page.locator('.atabs').evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(over, `tab bar at ${width} px`).toBeLessThanOrEqual(0);
    const cut = await page.locator('.atabs > button:visible, .atabs .amore > summary').evaluateAll((l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent));
    expect(cut, `labels cut off at ${width} px`).toEqual([]);
  }
});

test('poll tabs: wider screens look like the phone bar (over the blue edge, icon above label, divider before the gear)', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  await owner.addInitScript(() => localStorage.setItem('lang', '"de"'));
  const { id } = await (await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E tabs wide', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
  const page = await owner.newPage();
  for (const width of [375, 600, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?p=${id}&tab=answers`);
    await page.locator('.atabs').waitFor();
    const m = await page.evaluate(() => {
      const nav = document.querySelector('.atabs'), bar = nav.getBoundingClientRect(), blue = document.querySelector('.band').getBoundingClientRect();
      const tab = nav.querySelector('[data-atab="meetings"]'), b = tab.getBoundingClientRect(), ic = tab.querySelector('svg').getBoundingClientRect();
      return { above: blue.bottom - bar.top, below: bar.bottom - blue.bottom, over: nav.scrollWidth - nav.clientWidth,
        off: Math.abs((ic.left + ic.right) / 2 - (b.left + b.right) / 2), line: getComputedStyle(nav.querySelector('.aset')).borderLeftWidth };
    });
    expect(m.above, `on the blue at ${width} px`).toBeGreaterThan(10);
    expect(m.below, `below the blue at ${width} px`).toBeGreaterThan(20);
    expect(m.off, `icon centred at ${width} px`).toBeLessThan(1);
    expect(m.over, `tab bar at ${width} px`).toBeLessThanOrEqual(0);
    expect(m.line).toBe('1px');
  }
});
