// Account deletion with "Keep them anonymously" (docs/features/data-rights.md): the choice reaches the Worker.
import { expect, test } from '@playwright/test';
import { MAIL_PORT } from './serve-ports.mjs';
import { quiet, signIn, watchErrors } from './helpers.mjs';

test('delete account: keep answers anonymously', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  const { email } = await signIn(ctx, baseURL, 'Dana');
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?account');

  await page.locator('#del_open').click();
  const del = page.locator('#del_f');
  await expect(del.getByText('Your answers and messages in other people’s polls')).toBeVisible();
  await expect(del.locator('input[name=del_keep][value="0"]')).toBeChecked(); // delete everything by default
  await del.getByText('Keep them anonymously').click();
  await expect(del.locator('.choice .ch.on')).toHaveText(/Keep them anonymously/);
  if (process.env.E2E_SHOT) await del.screenshot({ path: process.env.E2E_SHOT });

  await page.locator('#del_send').click();
  await expect(page.locator('#del_step2')).toBeVisible();
  const mail = await (await fetch(`http://localhost:${MAIL_PORT}/last?to=${encodeURIComponent(email)}`)).json();
  const code = String(mail.text || mail.html || '').match(/\b(\d{3}\s?\d{3})\b/)[1].replace(/\s/g, '');
  await page.locator('#del_code').fill(code);
  const verify = page.waitForResponse((r) => r.url().endsWith('/api/me/delete/verify'));
  await page.locator('#del_ok').click();
  const r = await verify;
  expect(JSON.parse(r.request().postData() || '{}').keep).toBe(true);
  expect(r.status()).toBe(200); // the page leaves right away, so the body can't be read
  await expect(page).toHaveURL(/[?&]deleted/);
  expect(errors).toEqual([]);
});
