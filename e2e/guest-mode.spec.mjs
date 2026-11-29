// Guest mode (docs/features/guest-mode.md): answer without an account, see the poll on the signed-out home page,
// sign up and the answer moves into the account; delete my data in a poll.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

let OWNER = null;
async function makePoll(browser, baseURL, title) {
  if (!OWNER) { OWNER = await browser.newContext(); await signIn(OWNER, baseURL, 'Gina'); }
  const made = await OWNER.request.post('/api/polls', { headers: { origin: baseURL },
    data: { title, kind: 'single', startDate: day(1), endDate: day(5) } });
  expect(made.status()).toBe(201);
  return (await made.json()).id;
}
test.afterAll(async () => { if (OWNER) await OWNER.close(); OWNER = null; });

async function answerAsGuest(page, id, name) {
  await page.goto(`/?p=${id}`);
  await page.locator('#name').fill(name);
  await page.locator('#dgrid .day[data-day]').first().click();
  await page.locator('#saveBtn').click();
  await expect(page.getByText('Only saved on this device')).toBeVisible();
  await expect(page.locator('.gw').getByRole('button', { name: 'Create free account' })).toBeVisible();
}

test('guest answer shows on the home page and moves into a new account', async ({ browser, baseURL }) => {
  const id = await makePoll(browser, baseURL, 'E2E guest picnic');
  const ctx = await browser.newContext();
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await answerAsGuest(page, id, 'Hugo');

  await page.goto('/');
  const card = page.locator('.card', { hasText: 'Your polls in this browser' });
  await expect(card.getByRole('link', { name: 'E2E guest picnic' })).toBeVisible();
  await expect(card.getByText('Only saved on this device')).toBeVisible();

  // Sign up in the same browser (the code flow, outside the page), then load the page: the answer is claimed.
  await signIn(ctx, baseURL, 'Hugo');
  await page.goto('/');
  await expect(page.locator('#toast')).toContainText('now in your account');
  const mine = await (await ctx.request.get('/api/me/polls')).json();
  expect(JSON.stringify(mine)).toContain(id);
  const people = await (await OWNER.request.get(`/api/polls/${id}/participants`)).json();
  expect(people.participants.filter((p) => p.name === 'Hugo')).toHaveLength(1);
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('resp:')))).toEqual([]);

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('guest deletes their data in a poll', async ({ browser, baseURL }) => {
  const id = await makePoll(browser, baseURL, 'E2E guest delete');
  const ctx = await browser.newContext();
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await answerAsGuest(page, id, 'Ines');

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Delete my data in this poll' }).click();
  await expect(page.locator('#toast')).toContainText('deleted');
  const people = await (await OWNER.request.get(`/api/polls/${id}/participants`)).json();
  expect(people.participants.filter((p) => p.name === 'Ines')).toHaveLength(0);

  await page.goto('/');
  await expect(page.getByText('Your polls in this browser')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
