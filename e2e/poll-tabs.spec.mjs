// Poll tabs: More on phones, switching tabs off in Settings, yellow "new" dots (docs/features/poll-tabs.md).
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('a folded tab opens from More, and More then shows it', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E more', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const page = await ctx.newPage(); const errors = watchErrors(page);
  await page.goto(`/?p=${id}&tab=answers`);
  await page.locator('.atabs .amore > summary').click();
  await page.locator('.atabs [data-amenu="people"]').click();
  await expect(page.locator('#pane-people')).toBeVisible();
  await expect(page.locator('.atabs .amore > summary')).toHaveText('People');
  await expect(page.locator('.atabs .amore')).not.toHaveAttribute('open', '');
  await page.locator('.atabs .aset').click();
  await expect(page.locator('#pane-settings')).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});

test('switching Costs and Docs off in Settings hides them; a new cost by someone else gets a yellow dot', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const h = { origin: baseURL };
  const { id } = await (await ctx.request.post('/api/polls', { headers: h, data: { title: 'E2E tabs off', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const page = await ctx.newPage(); const errors = watchErrors(page);
  await page.goto(`/?p=${id}`);
  await openTab(page, 'settings');
  await page.locator('[data-sset="tabs"] > summary').click();
  await page.locator('[data-sset="tabs"] .sw:has(#s_tab_costs)').click();
  await page.locator('[data-sset="tabs"] .sw:has(#s_tab_docs)').click();
  await page.locator('#sf .savebar .btn').click();
  await expect(page.locator('.atabs')).not.toHaveAttribute('data-tabs', /costs|docs/);
  await expect(page.locator('.atabs')).toHaveAttribute('data-tabs', /^answers,meetings,questions,.*people,settings$/);
  expect((await (await ctx.request.get(`/api/polls/${id}`)).json()).poll.tabsOff).toEqual(['costs', 'docs']);

  // Costs back on; Ben, who answered, adds a cost → Olga sees the dot until she opens Costs.
  expect((await ctx.request.patch(`/api/polls/${id}`, { headers: h, data: { tabsOff: [] } })).ok()).toBe(true);
  const ben = await browser.newContext(); await signIn(ben, baseURL, 'Ben');
  const g = await (await ben.request.get(`/api/polls/${id}`)).json();
  expect((await ben.request.post(`/api/polls/${id}/instances/${g.instance.id}/responses`, { headers: h, data: { entries: Object.fromEntries(g.dates.map((d) => [d, 'y'])) } })).ok()).toBe(true);
  const me = (await (await ben.request.get(`/api/polls/${id}/costs`)).json()).me;
  expect((await ben.request.post(`/api/polls/${id}/costs`, { headers: h, data: { title: 'Charcoal', amount: 1500, currency: 'EUR', paidBy: me, mode: 'equal', split: [{ p: me }] } })).ok()).toBe(true);
  await page.goto(`/?p=${id}&tab=answers`);
  const dot = page.locator('.atabs > [data-atab="costs"] [data-tdot]');
  await expect(dot).toBeVisible();
  await page.locator('.atabs > [data-atab="costs"]').click();
  await expect(dot).toBeHidden();
  await page.reload();
  await expect(dot).toBeHidden();
  expect(errors).toEqual([]);
  await ben.close(); await ctx.close();
});
