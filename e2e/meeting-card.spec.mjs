// Meeting cards stay short (long description clamped, questions fold under one header) and have one ✎ that opens a
// tabbed editor: Details (with From the answers folded in, in folding sections) · Questions. The picker only offers this meeting's and the whole round's
// questions (docs/features/meetings.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;

test('meeting card: clamp, folding questions, one editor with tabs', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E dinner', kind: 'single', startDate: day(1), endDate: day(5) } });
  expect(made.status()).toBe(201);
  const id = (await made.json()).id;
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const long = 'Bring a dish if you like, we share starters. The table is booked under Kim. Parking is behind the building, '
    + 'entrance via the courtyard; by train take the S3 and walk ten minutes. Call if you are late.';
  const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: {
    meetings: [{ id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner', note: long },
      { id: 'mtgB', date: day(3), start: 19, end: 22, participants: 'all', title: 'Lunch' }],
    questions: [
      { type: 'radio', label: 'Starter for dinner', options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'meetings', ids: ['mtgA'] } },
      { type: 'yesno', label: 'Need a lift', link: { to: 'meetings', ids: ['mtgA'] } },
      { type: 'radio', label: 'Lunch only question', options: [{ label: 'A' }, { label: 'B' }], link: { to: 'meetings', ids: ['mtgB'] } },
      { type: 'long', label: 'Dietary needs', link: { to: 'poll' } }] } });
  expect(put.status()).toBe(200);

  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?p=${id}&tab=meetings`);
  const card = page.locator('[data-mtg="mtgA"]');
  await expect(card).toBeVisible();

  // Long description: clamped, Show more expands it.
  await expect(card.locator('.mnotes.clamp')).toHaveCount(1);
  await card.locator('[data-mmore]').click();
  await expect(card.locator('.mnotes.clamp')).toHaveCount(0);
  await expect(card.locator('[data-mmore]')).toHaveText('Show less');

  // Questions fold under one header with the count; tapping it shows / hides them.
  const sec = card.locator('.mqx-sec[data-mqopen="mtgA:*"]');
  await expect(sec).toContainText('Questions · 2');
  if (await sec.getAttribute('aria-expanded') === 'true') await sec.click();
  await expect(card.locator('.mqx-q')).toHaveCount(0);
  await sec.click();
  await expect(card.locator('.mqx-q')).toHaveCount(2);
  // No per-question edit buttons or Ask menu on the card: one ✎ in the header.
  await expect(card.locator('[data-mqedit], .mqask')).toHaveCount(0);
  await expect(card.locator('.macts [data-mdesc]')).toHaveCount(1);
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/card-phone.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // ✎ opens the editor on Details; Questions lists this meeting's questions; From the answers offers only this meeting's
  // and whole-round questions, with Summary | Per person once ticked.
  await card.locator('.macts [data-mdesc]').click();
  const ed = card.locator('.mdesc');
  await expect(ed.locator('#mdesc_t')).toBeVisible();
  await ed.locator('[data-mtabb="q"]').click();
  await expect(ed.locator('#mdesc_t')).toBeHidden();
  await expect(ed.locator('.mqm-r')).toHaveCount(2);
  await expect(ed.locator('.mqask.big')).toBeVisible();
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/editor-questions.png` });
  await ed.locator('[data-mtabb="d"]').click();
  await expect(ed.locator('[data-mtabb="i"]')).toHaveCount(0);
  await ed.locator('#minc > summary').click();
  const inc = ed.locator('.inc');
  // Sections start folded; the poll link is on by default (Links shows 1).
  await expect(inc.locator('[data-incsec="link"] .inc-n')).toHaveText('1');
  await expect(inc.locator('[data-inclink]')).toBeHidden();
  for (const k of ['link', 'who', 'own', 'round']) await inc.locator(`[data-incsec="${k}"] > summary`).click();
  await inc.locator('[data-inclink]').uncheck();
  await expect(inc.locator('[data-incsec="link"] .inc-n')).toBeHidden();
  await expect(inc).toContainText('Starter for dinner');
  await expect(inc).toContainText('Dietary needs');
  await expect(inc).not.toContainText('Lunch only question');
  const row = inc.locator('.inc-row', { hasText: 'Starter for dinner' });
  await expect(row.locator('.inc-m')).toBeHidden();
  await row.locator('input').check();
  await row.locator('[data-incv="each"]').click();
  await inc.locator('.inc-row', { hasText: 'Who’s coming' }).locator('input').check();
  await expect(ed.locator('#mincn')).toHaveText('2');
  await expect(inc.locator('[data-incsec="own"] .inc-n')).toHaveText('1');
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/editor-answers.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await ed.locator('[data-mdescsave]').click();
  await expect(page.locator('.toast').last()).toContainText('Saved');
  const after = await (await owner.request.get(`/api/polls/${id}`)).json();
  const ma = after.instance.meetings.find((m) => m.id === 'mtgA');
  const q1 = after.instance.questions.find((q) => q.label === 'Starter for dinner');
  expect(ma.inc).toEqual({ who: true, qs: [{ id: q1.id, each: true }], noLink: true });
  // The live answers fold under their own header on the card.
  await expect(card.locator('[data-mansopen="mtgA:ans"]')).toBeVisible();
  if (SHOTS) {
    await page.setViewportSize({ width: 1200, height: 900 });
    await card.locator('.macts [data-mdesc]').click();
    await card.locator('#minc > summary').click();
    await card.screenshot({ path: `${SHOTS}/editor-desktop.png` });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => localStorage.setItem('lang', '"de"'));
    await page.reload();
    await card.locator('.macts [data-mdesc]').click();
    await card.locator('#minc > summary').click();
    await card.screenshot({ path: `${SHOTS}/editor-de.png` });
    await card.locator('[data-mdesccancel]').click();
    await card.screenshot({ path: `${SHOTS}/card-de.png` });
  }
  expect(errs).toEqual([]);
});
