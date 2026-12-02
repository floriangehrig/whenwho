// The Questions tab has one section per meeting (General first); whether a question can be answered shows on its row. Meeting cards
// nest their questions under one header (docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('questions tab: sections by meeting, state on the row', async ({ browser, baseURL }) => {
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
  await expect(list.locator('[data-qsec]')).toHaveCount(2); // General, Dinner
  await expect(list.locator('[data-qsec="poll"]')).toContainText('The big picture');
  const dinner = list.locator('#qs_m_mtgA');
  await expect(dinner).toContainText('Dinner');
  await expect(dinner.locator('.qrw')).toHaveCount(2); // Starter and the after-meeting question
  const up = dinner.locator('.qrw.late');
  await expect(up).toContainText('How was the dinner?');
  await expect(up).toContainText('Opens');
  await expect(up.locator('[data-qopen]')).toHaveAttribute('aria-expanded', 'false');
  // All of General is closed, so it starts folded; opening it sticks after a reload.
  const weekend = page.locator('#qs_poll .qcard', { hasText: 'Which weekend?' });
  await expect(page.locator('#qs_poll')).toHaveClass(/shut/);
  await list.locator('[data-qsec="poll"]').click();
  await expect(weekend).toContainText('closed');
  await page.reload();
  await expect(page.locator('#qs_poll')).not.toHaveClass(/shut/);
  await expect(weekend).toBeVisible();
  await expect(page.locator('[data-qgshow]')).toHaveCount(0); // no to-do list, no filter button
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  // The organiser can edit a question that opens later.
  await up.locator('[data-qopen]').click();
  await expect(up).toContainText('Opens after');
  await up.locator('.qmore summary').click();
  await up.locator('.qmore [data-qedit]').click();
  await expect(page.locator('#qeForm')).toBeVisible();

  // Meeting card: questions sit in the Questions tab, each with a sub-line.
  await page.goto(`/?p=${id}&tab=meetings`);
  const card = page.locator('[data-mtg="mtgA"]');
  await card.locator('[data-mtabb="q"]').click();
  await expect(card.locator('.mqx-l .mqx-q:not(.qlate)')).toHaveCount(1);
  await expect(card.locator('.mqx-l .mqx-q:not(.qlate) .mqx-sub')).toContainText('2 options');
  // The after-meeting question shows too, greyed with its date, under its Afterglow heading.
  await expect(card.locator('.mqx-l .mqx-q.qlate')).toContainText('Opens');
  await expect(card.locator('.mqx-l .qtim-h')).toHaveCount(2);
  expect(errs).toEqual([]);
});

test('questions tab: which section, moving inside it, old saved filters', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E zones', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const A = { id: 'mtgA', date: day(5), start: 19, end: 22, participants: 'all', title: 'Dinner' }, B = { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' };
  const G = { id: 'grpDinner1', type: 'group', label: 'Dinner form', link: { to: 'meetings', ids: ['mtgA'] }, who: { mode: 'all' } };
  const put = (data) => owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data });
  const qs = [
    { type: 'yesno', label: 'Gen one', link: { to: 'poll' } }, { type: 'yesno', label: 'Lunch one', link: { to: 'meetings', ids: ['mtgB'] } },
    { type: 'yesno', label: 'Gen two', link: { to: 'poll' } }, { type: 'yesno', label: 'Both', link: { to: 'meetings', ids: ['mtgA', 'mtgB'] } },
    { type: 'rating', label: 'Every', rating: { max: 5 }, link: { to: 'after' } }, { type: 'yesno', label: 'In the form', grp: G.id, link: { to: 'poll' } }];
  let r = await put({ meetings: [A, B], questions: [G, ...qs] });
  expect(r.status(), await r.text()).toBe(200);

  const page = await owner.newPage(), errs = watchErrors(page);
  await page.addInitScript((k) => localStorage.setItem(k, JSON.stringify({ g: 'state', f: ['todo'] })), `qgrp:${id}`);
  await page.goto(`/?p=${id}&tab=questions`);
  const list = page.locator('#questions .qlist').first();
  await expect(list.locator('.hsc.sec')).toHaveCount(3); // the saved filter hides nothing (no to-do list)
  // By date: Lunch, then the Dinner questionnaire as its own card, then the section for several meetings.
  expect(await list.evaluate((e) => [...e.children].map((c) => c.id || c.className))).toEqual(['qs_poll', 'qs-gh', 'qs_m_mtgB', expect.stringMatching(/^qg_/), 'qs_many']);
  await expect(page.locator('#qs_many .qrw')).toHaveText([/Both/, /Every/]);
  await expect(page.locator('#qs_many .hsc-h')).toContainText('Across meetings'); // not all of them after-meeting questions
  await expect(page.locator('#qs_many .hsc-h')).toContainText('All meetings');
  await expect(list.locator('.qgroup')).toContainText('In the form');

  // Move down skips the questions of other sections.
  const row = page.locator('#qs_poll .qrw', { hasText: 'Gen one' });
  await row.locator('.qmore summary').click();
  await row.locator('[data-qmv][data-d="1"]').click();
  await expect(page.locator('#qs_poll .qrw')).toHaveText([/Gen two/, /Gen one/]);
  await expect.poll(async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions.map((q) => q.label).filter((l) => /^Gen/.test(l))).toEqual(['Gen two', 'Gen one']);

  // One confirmed meeting left: "after every meeting" belongs to it; the deleted meeting's question is in General.
  r = await put({ meetings: [A] });
  expect(r.status(), await r.text()).toBe(200);
  await page.reload();
  await expect(page.locator('#qs_m_mtgA')).toContainText('Every');
  await expect(page.locator('#qs_poll')).toContainText('Lunch one');
  await expect(page.locator('#qs_many')).toHaveCount(0);
  expect(errs).toEqual([]);
});
