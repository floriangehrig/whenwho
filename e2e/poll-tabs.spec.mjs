// Poll tabs: More on phones, switching tabs off in Settings, yellow "new" dots (docs/features/poll-tabs.md).
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('a tab picked from More takes the 4th slot; "⋯ More" stays and opens again', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E more', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const page = await ctx.newPage(); const errors = watchErrors(page);
  await page.goto(`/?p=${id}&tab=answers`);
  const summary = page.locator('.atabs .amore > summary'), visible = () => page.locator('.atabs > [data-atab]:visible').evaluateAll((l) => l.map((b) => b.dataset.atab));
  const menu = () => page.locator('.atabs [data-amenu]').evaluateAll((l) => l.map((b) => b.dataset.amenu));
  await expect.poll(visible).toEqual(['answers', 'meetings', 'questions', 'lists', 'settings']);
  await summary.click();
  await expect.poll(menu).toEqual(['costs', 'docs', 'people']);
  await page.locator('.atabs [data-amenu="people"]').click();
  await expect(page.locator('#pane-people')).toBeVisible();
  // People takes Lists' slot, Lists goes into More; More keeps its ⋯ and name and isn't marked open.
  await expect.poll(visible).toEqual(['answers', 'meetings', 'questions', 'people', 'settings']);
  await expect(page.locator('.atabs > [data-atab="people"]')).toHaveClass(/\bon\b/);
  await expect(summary).toHaveText('More');
  await expect(summary).not.toHaveClass(/\bon\b/);
  await expect(page.locator('.atabs .amore')).not.toHaveAttribute('open', '');
  await summary.click();
  await expect(page.locator('.atabs .amore')).toHaveAttribute('open', '');
  await expect.poll(menu).toEqual(['lists', 'costs', 'docs']);
  // People keeps its slot when another tab in the row is opened; a second pick from More swaps again.
  await page.locator('.atabs .amore [data-amenu="docs"]').click();
  await expect(page.locator('#pane-docs')).toBeVisible();
  await expect.poll(visible).toEqual(['answers', 'meetings', 'questions', 'docs', 'settings']);
  await page.locator('.atabs > [data-atab="answers"]').click();
  await expect.poll(visible).toEqual(['answers', 'meetings', 'questions', 'docs', 'settings']);
  await summary.click();
  await page.locator('.atabs [data-amenu="lists"]').click();
  await expect.poll(visible).toEqual(['answers', 'meetings', 'questions', 'lists', 'settings']);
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

test('Lists has its own switch: off hides the Lists tab (German, 360 px, nothing overflows)', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E lists off', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const page = await ctx.newPage(); const errors = watchErrors(page);
  await page.goto(`/?p=${id}`);
  await expect(page.locator('.atabs')).toHaveAttribute('data-tabs', /questions,lists,/);
  await openTab(page, 'settings');
  await page.locator('[data-sset="tabs"] > summary').click();
  const row = page.locator('[data-sset="tabs"] .sw:has(#s_tab_lists)');
  await expect(page.locator('[data-sset="tabs"]')).toContainText('Aufgaben- und Packlisten');
  await row.scrollIntoViewIfNeeded();
  const spill = await page.locator('[data-sset="tabs"]').evaluate((s) => [...s.querySelectorAll('*')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow === 'visible' && e.clientWidth > 0).length);
  expect(spill).toBe(0);
  await page.screenshot({ path: '.e2e-results/tabs-lists-switch-de-360.png' });
  await row.click();
  await page.locator('#sf .savebar .btn').click();
  await expect(page.locator('.atabs')).not.toHaveAttribute('data-tabs', /lists/);
  expect((await (await ctx.request.get(`/api/polls/${id}`)).json()).poll.tabsOff).toEqual(['lists']);
  expect(errors).toEqual([]);
  await ctx.close();
});
