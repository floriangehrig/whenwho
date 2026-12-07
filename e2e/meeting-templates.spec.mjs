// Questions for every meeting with timing (Right away / Warm-up / Afterglow) and picked meetings; the Questions tab clusters
// (Whole poll, Every round, Meet-ups) and Settings → Questions → Not open yet (greyed / hidden). docs/features/questions.md
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const width of [360, 1100]) test(`meeting questions open right away, before or after (${width}px)`, async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width, height: 800 }, locale: 'de-DE' });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E templates', kind: 'single', startDate: day(1), endDate: day(10), meetApply: true,
    questions: [{ type: 'yesno', label: 'Plus-one?' }],
    meetQuestions: [{ type: 'short', label: 'Bring anything?' }, { type: 'long', label: 'Prepare?', open: 'before', days: 2, meets: ['Kickoff'] },
      { type: 'rating', label: 'How was it?', open: 'after', days: 1 }] } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
    meetings: [{ id: 'mtgK', date: day(5), start: 19, end: 21, title: 'Kickoff' }, { id: 'mtgJ', date: day(8), start: 19, end: 21, title: 'Jam' }] } });
  expect(r.status(), await r.text()).toBe(200);

  const page = await owner.newPage(), errs = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem('lang', 'de'));
  const noSpill = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.goto(`/?p=${id}&tab=questions`);
  await expect(page.locator('#qs_poll .hsc-h')).toContainText('Ganze Umfrage');
  await expect(page.locator('#questions .qs-gh')).toHaveText(/Termine/i);
  const kick = page.locator('#qs_m_mtgK');
  await expect(kick.locator('.qtim-h')).toHaveCount(3); // Sofort, Vorab (2 Tage vorher), Nachklang (1 Tag danach)
  await expect(kick.locator('.qtim-h').nth(1)).toContainText('2 Tage vorher');
  await expect(kick.locator('.qtim-h.off')).toHaveCount(2); // not open yet: greyed
  await expect(kick.locator('.qrw.late')).toHaveCount(2);
  await expect(page.locator('#qs_m_mtgJ .qtim-h')).toHaveCount(2); // Prepare? is only for Kickoff
  await noSpill();

  // The meeting card groups them the same way, the later ones greyed with their date.
  await page.goto(`/?p=${id}&tab=meetings`);
  const card = page.locator('#meetings .mcd', { hasText: 'Kickoff' });
  if ((await card.locator('.mcd-h').getAttribute('aria-expanded')) !== 'true') await card.locator('.mcd-h').click();
  await card.locator('[data-mtabb="q"]').click();
  await expect(card.locator('.qtim-h')).toHaveCount(3);
  await expect(card.locator('.mqx-q.qlate')).toHaveCount(2);
  await expect(card.locator('.mqx-q.qlate').first()).toContainText('Öffnet');
  await noSpill();

  // Settings: Opens / Applies to on a template, Not open yet = Hidden.
  await page.goto(`/?p=${id}&tab=settings`);
  await page.locator('.atabs [data-atab="settings"]').click();
  const sec = page.locator('[data-sset="questions"]');
  if (!await sec.evaluate((d) => d.open)) await sec.locator('summary').first().click();
  await sec.locator('[data-mqtopen]', { hasText: 'How was it?' }).click();
  await expect(sec.locator('[data-mqtopn$=":after"]')).toHaveClass(/on/);
  await expect(sec.locator('[data-mqtdays]')).toHaveValue('1');
  await sec.locator('[data-mqtmall$=":pick"]').click();
  await sec.locator('[data-mqtmeet]', { hasText: 'Jam' }).click();
  await sec.locator('[data-for="s_hlater"] [data-sans="hide"]').click();
  await noSpill();
  await page.locator('#sf .setbar .btn.primary').click();
  await expect.poll(async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).poll.hideLater).toBe(true);
  const g = await (await owner.request.get(`/api/polls/${id}`)).json();
  expect(g.poll.meetQuestions.find((x) => x.label === 'How was it?').meets).toEqual(['Jam']);
  expect(g.instance.questions.filter((q) => q.label === 'How was it?').map((q) => q.link.ids)).toEqual([['mtgJ']]);
  expect(errs).toEqual([]);

  // A guest doesn't see questions that aren't open yet.
  const guest = await browser.newContext({ viewport: { width, height: 800 } });
  await quiet(guest);
  const gp = await guest.newPage();
  await gp.goto(`/?p=${id}&tab=questions`);
  await expect(gp.locator('#qs_poll')).toBeVisible();
  await expect(gp.locator('#questions .qrw.late')).toHaveCount(0);
  await expect(gp.locator('#qs_m_mtgK')).toContainText('Bring anything?');
  await expect(gp.locator('#questions')).not.toContainText('Prepare?');
  await guest.close();
  await owner.close();
});

// "Gilt für" in the question editor moves a question: into Every meeting (with Opens and Meetings) and back out (docs/features/questions.md).
test('moving a question to every meeting and back (360px, German)', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width: 360, height: 800 }, locale: 'de-DE' });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E move', kind: 'single', startDate: day(1), endDate: day(10),
    questions: [{ type: 'radio', label: 'Jam or cover?', options: [{ label: 'Jam' }, { label: 'Cover' }] }] } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
    meetings: [{ id: 'mtgK', date: day(5), start: 19, end: 21, title: 'Kickoff' }, { id: 'mtgJ', date: day(8), start: 19, end: 21, title: 'Jam' }] } });
  expect(r.status(), await r.text()).toBe(200);
  const get = async () => (await (await owner.request.get(`/api/polls/${id}`)).json());

  const page = await owner.newPage(), errs = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem('lang', 'de'));
  const noSpill = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  const edit = async (row) => {
    const h = row.locator('[data-qopen]'); if (await h.getAttribute('aria-expanded') !== 'true') await h.click();
    await row.locator('.qmore summary').click(); await row.locator('.qmore [data-qedit]').click();
    await expect(page.locator('#qeForm')).toBeVisible();
  };
  const appliesTo = async (to) => { await page.locator('#qeForm .qdd[data-qdd="link"] > summary').click(); await page.locator(`#qeForm [data-qelink="${to}"]`).click(); };
  await page.goto(`/?p=${id}&tab=questions`);
  await edit(page.locator('#qs_poll .qrw', { hasText: 'Jam or cover?' }));
  await appliesTo('meet');
  await expect(page.locator('#qeForm .qdd[data-qdd="link"]')).not.toHaveAttribute('open', '');
  await page.locator('#qeForm [data-mqtopn$=":before"]').click();
  await page.locator('#qeForm [data-mqtdays]').fill('2');
  await page.locator('#qeForm [data-mqtmall$=":pick"]').click();
  await page.locator('#qeForm [data-mqtmeet]', { hasText: 'Jam' }).click();
  await expect(page.locator('#qeForm .msc')).toContainText('Kommende Termine');
  await noSpill();
  await page.locator('#qeForm .primary').click();
  await expect.poll(async () => (await get()).poll.meetQuestions.length).toBe(1);
  let g = await get();
  expect(g.poll.meetQuestions[0]).toMatchObject({ label: 'Jam or cover?', open: 'before', days: 2, meets: ['Jam'] });
  expect(g.instance.questions.map((q) => [q.label, q.link])).toEqual([['Jam or cover?', { to: 'after', ids: ['mtgJ'], when: 'before', days: 2 }]]);
  await expect(page.locator('#qs_poll')).toHaveCount(0);
  await expect(page.locator('#qs_m_mtgJ')).toContainText('Jam or cover?');

  // Back to the whole poll from the meeting's copy: the template goes, one question for the poll stays.
  await edit(page.locator('#qs_m_mtgJ .qrw', { hasText: 'Jam or cover?' }));
  await expect(page.locator('#qeForm .qe-tplb')).toContainText('Optionen → Fragen');
  await appliesTo('poll');
  await page.locator('#qeForm .primary').click();
  await expect.poll(async () => (await get()).poll.meetQuestions.length).toBe(0);
  g = await get();
  expect(g.instance.questions.map((q) => [q.label, q.link, q.who.mode, !!q.mtpl])).toEqual([['Jam or cover?', { to: 'poll' }, 'all', false]]);
  await expect(page.locator('#qs_poll')).toContainText('Jam or cover?');
  expect(errs).toEqual([]);
  await owner.close();
});
