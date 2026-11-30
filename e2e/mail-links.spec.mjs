// Links in emails (src/mail-pitch.js): ?guide=home|push opens the device guide, ?account&signup the sign-up form.
import { expect, test } from '@playwright/test';
import { signIn, watchErrors } from './helpers.mjs';

// No quiet(): the first-visit tour must stay away by itself.
async function open(browser, path, { signedIn, baseURL } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  if (signedIn) await signIn(ctx, baseURL, 'Mila');
  const page = await ctx.newPage(), errors = watchErrors(page);
  await page.goto(path);
  return { ctx, page, errors };
}

for (const [topic, title] of [['home', /Install when-who|Add to Home Screen/], ['push', 'Turn on notifications']]) {
  test(`?guide=${topic} opens the device guide, without a tour on top`, async ({ browser }) => {
    const { ctx, page, errors } = await open(browser, `/?guide=${topic}`);
    await expect(page.locator('#hsdlg')).toBeVisible();
    await expect(page.locator('#hs_h')).toHaveText(title);
    await page.waitForTimeout(1200);
    await expect(page.locator('#tourb')).toHaveCount(0);
    expect(new URL(page.url()).search).toBe('');
    await page.locator('[data-hsclose]').click();
    await expect(page.locator('#hsdlg')).toBeHidden();
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

test('?guide=push works signed in', async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, '/?guide=push', { signedIn: true, baseURL });
  await expect(page.locator('#hsdlg')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.locator('#tourb')).toHaveCount(0);
  expect(errors).toEqual([]);
  await ctx.close();
});

test('?account&signup opens the sign-up form signed out', async ({ browser }) => {
  const { ctx, page, errors } = await open(browser, '/?account&signup');
  await expect(page.locator('#signin form.codef[data-mode="signup"]')).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.locator('#tourb')).toHaveCount(0);
  expect(new URL(page.url()).search).toBe('?account');
  await expect(page.locator('main [data-opensignin="signup"]')).toHaveText('Create account');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('?account&signup is just the account page signed in', async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await open(browser, '/?account&signup', { signedIn: true, baseURL });
  await expect(page.locator('.hero-me')).toBeVisible();
  expect(new URL(page.url()).search).toBe('?account');
  expect(errors).toEqual([]);
  await ctx.close();
});
