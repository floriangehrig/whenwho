// The Questions tab groups questions by whether people can answer them: Open now · Coming up (after-meeting questions
// whose window hasn't opened, as slim rows with the opening date) · Closed (folded). Meeting cards nest their questions
// under one header (docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('questions tab: open now, coming up, closed', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E sections', kind: 'single', startDate: day(1), endDate: day(5) } });
  const id = (await made.json()).id;
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: {
    meetings: [{ id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner' }],
    questions: [
      { type: 'radio', label: 'Starter', options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'meetings', ids: ['mtgA'] } },
      { type: 'rating', label: 'How was the dinner?', rating: { max: 5 }, link: { to: 'after', ids: ['mtgA'] } },
      { type: 'radio', label: 'Which weekend?', closed: true, options: [{ label: 'Sat' }, { label: 'Sun' }], link: { to: 'poll' } }] } });
  expect(put.status()).toBe(200);

  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?p=${id}&tab=questions`);
  const list = page.locator('#questions .qlist');
  await expect(list.locator('[data-qsec="live"]')).toContainText('Open now');
  await expect(list.locator('[data-qcard]').first()).toContainText('Starter');
  // The after-meeting question is a hatched "coming up" row, not a normal card.
  const up = list.locator('.qup-r', { hasText: 'How was the dinner?' });
  await expect(up).toBeVisible();
  await expect(up).toContainText('After Dinner');
  await expect(list.locator('[data-qsec="up"]')).toContainText('People can’t answer these yet');
  // Closed starts folded; tapping the header shows it, and that sticks after a reload.
  await expect(list.locator('.qcard', { hasText: 'Which weekend?' })).toHaveCount(0);
  await list.locator('[data-qsec="closed"]').click();
  await expect(list.locator('.qcard', { hasText: 'Which weekend?' })).toBeVisible();
  await page.reload();
  await expect(page.locator('#questions .qcard', { hasText: 'Which weekend?' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // ✎ on a coming-up row opens the editor in place.
  await page.locator('#questions .qup-r [data-qedit]').click();
  await expect(page.locator('#qeForm')).toBeVisible();

  // Meeting card: questions sit under the section header, each with its icon tile and a sub-line.
  await page.goto(`/?p=${id}&tab=meetings`);
  const card = page.locator('[data-mtg="mtgA"]');
  const sec = card.locator('.mqx-sec[data-mqopen="mtgA:*"]');
  if (await sec.getAttribute('aria-expanded') !== 'true') await sec.click();
  await expect(card.locator('.mqx-l .mqx-q .mqx-ic')).toHaveCount(1);
  await expect(card.locator('.mqx-l .mqx-sub')).toContainText('2 options');
  expect(errs).toEqual([]);
});
