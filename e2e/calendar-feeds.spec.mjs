// Calendar links (docs/features/poll-groups.md): Subscribe ▾ for all polls in the Calendar tab, Upcoming and Account,
// with Events · Busy only and saved Include options.
import { expect, test } from '@playwright/test';
import { signIn, quiet, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('subscribe to all polls: links, saved options, busy only', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await signIn(ctx, baseURL, 'Fiona');
  await quiet(ctx);
  const headers = { origin: baseURL };
  expect((await ctx.request.post('/api/polls', { headers, data: { title: 'E2E choir', kind: 'single', startDate: day(1), endDate: day(5), deadline: day(2) } })).status()).toBe(201);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?view=calendar');

  const menu = page.locator('#cv_bar [data-feedmenu="all"]');
  await menu.locator('summary').click();
  await expect(menu.locator('[data-fsub="google"]')).toBeVisible();
  // Tick Reply-by dates: saved on the account, still ticked after a reload.
  const dl = menu.locator('[data-fopt="d"]');
  await expect(dl).toHaveAttribute('aria-checked', 'false');
  await dl.click();
  await expect(dl).toHaveAttribute('aria-checked', 'true');
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  const feed = await (await ctx.request.get('/api/me/feed')).json();
  expect(feed.opts).toEqual({ m: 1, d: 1, v: 0 });
  const ics = await (await ctx.request.get(feed.feed)).text();
  expect(ics).toContain('Reply by · E2E choir');
  await page.reload();
  await page.locator('#cv_bar [data-feedmenu="all"] summary').click();
  await expect(page.locator('#cv_bar [data-fopt="d"]')).toHaveAttribute('aria-checked', 'true');
  // Busy only greys the ticks and copies the busy link.
  await page.locator('#cv_bar [data-fshow="1"]').click();
  await expect(page.locator('#cv_bar [data-fopt="d"]')).toBeDisabled();
  await expect(page.locator('#cv_bar [data-fsub="copy"]')).toContainText('Copy busy link');

  // The same link on the Inbox (Upcoming) and as the All polls row on the Account page.
  await page.goto('/');
  await expect(page.locator('#hp_upc [data-feedmenu="all"]')).toBeVisible();
  await page.goto('/?account');
  await expect(page.locator('#fdbox .fd-all')).toContainText('All polls');
  expect(errors).toEqual([]);
  await ctx.close();
});
