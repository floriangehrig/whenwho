// Usage stats (?stats): owner only, linked in the account menu (docs/features/stats.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

test('the owner opens the stats from the account menu and switches the range', async ({ page, context, baseURL }) => {
  await quiet(context);
  const errors = watchErrors(page);
  await signIn(context, baseURL, 'Olga', 'stats-owner@example.com');
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.locator('details.me > summary').click();
  await page.getByRole('link', { name: 'Stats' }).click();
  await expect(page.getByRole('heading', { name: 'Stats', level: 1 })).toBeVisible();
  const signups = page.locator('.st-plot[data-st=signup]');
  await expect(signups.locator('i')).toHaveCount(30);
  await page.getByRole('button', { name: '7 days' }).click();
  await expect(signups.locator('i')).toHaveCount(7);
  await signups.focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.card', { has: signups }).locator('[data-stout]')).toHaveText(/: [1-9]/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('nobody else sees the stats', async ({ page, context, baseURL }) => {
  await quiet(context);
  await signIn(context, baseURL, 'Nora');
  await page.goto('/?stats');
  await expect(page.getByText('only for the site’s owner')).toBeVisible();
  await page.locator('details.me > summary').click();
  await expect(page.getByRole('link', { name: 'Stats' })).toHaveCount(0);
});
