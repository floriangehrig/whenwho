// Questions for every meeting with timing (Right away / Warm-up / Afterglow) and picked meetings; the Questions tab clusters
// (The big picture, Meet-ups) and Settings → Questions → Not open yet (greyed / hidden). docs/features/questions.md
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
  await expect(page.locator('#qs_poll .hsc-h')).toContainText('Das große Ganze');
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
