// The flow CLAUDE.md used to ask for by hand: create a poll, answer it as someone else, see it as the owner.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

test('owner creates a poll, a guest answers, the owner sees it', async ({ browser, baseURL }) => {
  const ownerCtx = await browser.newContext();
  await signIn(ownerCtx, baseURL, 'Olga');
  await quiet(ownerCtx);
  const page = await ownerCtx.newPage();
  const errors = watchErrors(page);

  // Create through the real New poll form (default dates).
  await page.goto('/?new');
  await page.locator('#title').fill('E2E board games');
  await page.locator('#createBtn').click();
  await expect(page).toHaveURL(/[?&]p=[A-Za-z0-9]+/);
  const pollId = new URL(page.url()).searchParams.get('p');
  await expect(page.getByText('E2E board games').first()).toBeVisible();

  // A guest in a separate browser context (no cookies) opens the shared link.
  const guestCtx = await browser.newContext();
  const guest = await guestCtx.newPage();
  const guestErrors = watchErrors(guest);
  await guest.goto(`/?p=${pollId}`);
  await expect(guest.getByText('E2E board games').first()).toBeVisible();

  // The guest answers through the same API the page uses.
  const poll = await (await guest.request.get(`/api/polls/${pollId}`)).json();
  const entries = Object.fromEntries(poll.dates.slice(0, 2).map((d) => [d, 'y']));
  const r = await guest.request.post(`/api/polls/${pollId}/instances/${poll.instance.id}/responses`, {
    headers: { origin: baseURL }, data: { name: 'Gerd', entries } });
  expect(r.status()).toBe(201);

  // The owner reloads and sees the answer under Results.
  await page.reload();
  await expect(page.getByText('1 answer').first()).toBeVisible();
  await page.getByRole('tab', { name: 'Results' }).click();
  await expect(page.getByText('Everyone (1)').first()).toBeVisible();
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'People' }).click();
  await expect(page.getByText('Gerd', { exact: true }).filter({ visible: true }).first()).toBeVisible();

  // The overview's Polls tab lists the poll (docs/features/home-tabs.md).
  await page.goto('/?view=polls');
  await expect(page.getByText('E2E board games').first()).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
  expect(guestErrors, guestErrors.join('\n')).toEqual([]);
  await ownerCtx.close(); await guestCtx.close();
});

test('the page speaks German when asked', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ locale: 'de-DE' });
  await signIn(ctx, baseURL, 'Dora');
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.addInitScript(() => { try { localStorage.setItem('lang', 'de'); } catch { /* ignore */ } });
  await page.goto('/?new');
  await expect(page.locator('#title')).toHaveAttribute('placeholder', /Titel/);
  await expect(page.locator('html')).toHaveAttribute('lang', 'de');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
