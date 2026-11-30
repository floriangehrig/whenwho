// Questions tab with to-do lists: By person and filter chips (docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('questions tab: by person, filters', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E group by', kind: 'single', startDate: day(1), endDate: day(5) } });
  const id = (await made.json()).id;
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: {
    meetings: [{ id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner' }],
    questions: [
      { type: 'radio', label: 'Starter', options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'meetings', ids: ['mtgA'] } },
      { type: 'yesno', label: 'Coming by car?', link: { to: 'poll' } },
      { type: 'yesno', label: 'Already decided', closed: true, link: { to: 'poll' } },
      { type: 'signup', label: 'Who brings what', options: [{ label: 'Grill' }, { label: 'Drinks', slots: 2 }], link: { to: 'poll' } }] } });
  expect(put.status()).toBe(200);
  const q = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions.find((x) => x.type === 'signup');
  const grill = q.options.find((o) => o.label === 'Grill');
  const took = await owner.request.post(`/api/polls/${id}/instances/${iid}/tasks`, { headers: { origin: baseURL }, data: { qid: q.id, act: 'claim', oid: grill.id } });
  expect(took.status()).toBe(200);

  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?p=${id}&tab=questions`);
  const bar = page.locator('#questions .qgbar');
  const list = page.locator('#questions .qlist');
  await expect(bar).toHaveCount(0); // folded behind the filter button
  await page.locator('[data-qgshow]').click();
  await expect(bar.locator('[data-qgrp]')).toHaveText(['By person']);

  // Sections: General, Dinner, then the to-do list as its own section.
  await expect(list.locator('#qs_poll')).toContainText('Coming by car?');
  await expect(list.locator('#qs_m_mtgA')).toContainText('Starter');
  await expect(list.locator('.tksec')).toContainText('Who brings what');

  // Person: Drinks is unassigned, Grill is mine; other questions after them.
  await bar.locator('[data-qgrp="person"]').click();
  await expect(list.locator('[data-qsec]').first()).toContainText('Unassigned');
  await expect(list.locator('.qtk-r', { hasText: 'Drinks' })).toContainText('2 left');
  await expect(list.locator('[data-qsec]', { hasText: 'You' })).toBeVisible();
  await expect(list.locator('[data-qsec]', { hasText: 'Other questions' })).toContainText('3');

  // Compact view is in the bar (a closed question shows its result) and works there.
  await bar.locator('[data-qfold]').click();
  await expect(bar.locator('[data-qfold]')).toHaveAttribute('aria-pressed', 'true');
  await bar.locator('[data-qfold]').click();

  // Filter Mine: only Grill; it sticks after a reload; Clear brings everything back.
  await bar.locator('[data-qflt="mine"]').click();
  await expect(list.locator('.qtk-r')).toHaveCount(1);
  await expect(list.locator('.qtk-r')).toContainText('Grill');
  await page.reload();
  await expect(page.locator('#questions [data-qflt="mine"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#questions .qtk-r')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // A person row jumps to the item in its list (sections, filters off).
  await page.locator('#questions .qtk-r', { hasText: 'Grill' }).click();
  await expect(page.locator('#questions [data-qgrp="person"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.qopt.tk', { hasText: 'Grill' })).toBeInViewport();

  // To answer: only the two unanswered questions.
  if (await page.locator('[data-qgshow]').getAttribute('aria-expanded') !== 'true') await page.locator('[data-qgshow]').click();
  await page.locator('#questions [data-qflt="todo"]').click();
  await expect(page.locator('#questions .qlist [data-qcard]')).toHaveCount(2);
  expect(errs).toEqual([]);
});
