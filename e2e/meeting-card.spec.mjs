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

  // Two tabs, also while reading. There are questions to answer, so it opens on Questions: the first one open, the rest folded.
  const tab = (k) => card.locator(`[data-mtabb="${k}"]`);
  await expect(tab('q')).toHaveAttribute('aria-selected', 'true');
  await expect(tab('q').locator('.count')).toHaveText('2');
  await expect(card.locator('.mqx-q')).toHaveCount(2);
  await expect(card.locator('.mqx-q.fold')).toHaveCount(1);
  await expect(card.locator('.mqx-sec')).toHaveCount(0);
  await expect(card.locator('.mnotes')).toBeHidden();
  // Answering doesn't fold the question or change the tab; the count follows.
  await card.locator('.mqx-q .qpick').first().click();
  await expect(tab('q').locator('.count')).toHaveText('1');
  await expect(card.locator('.mqx-q.fold')).toHaveCount(1);
  await expect(tab('q')).toHaveAttribute('aria-selected', 'true');
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/card-questions.png` });

  // Details: long description clamped, Show more expands it.
  await tab('d').click();
  await expect(card.locator('.mqx-q').first()).toBeHidden();
  await expect(card.locator('.mnotes.clamp')).toHaveCount(1);
  await card.locator('[data-mmore]').click();
  await expect(card.locator('.mnotes.clamp')).toHaveCount(0);
  await expect(card.locator('[data-mmore]')).toHaveText('Show less');
  await expect(tab('d')).toHaveAttribute('aria-selected', 'true');
  // No per-question edit buttons or Ask menu on the card: one ✎.
  await expect(card.locator('[data-mqedit], .mqask')).toHaveCount(0);
  await expect(card.locator('.macts [data-mdesc]')).toHaveCount(1);
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/card-phone.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // ✎ edits the tab in place. Typed text survives switching tabs; the extra text appears on tap.
  await card.locator('.macts [data-mdesc]').click();
  const ed = card.locator('.mdesc');
  await expect(ed.locator('#mdesc_t')).toBeVisible();
  await expect(ed.locator('#mdesc_x')).toBeHidden();
  await ed.locator('[data-mxadd]').click();
  await expect(ed.locator('[data-mxadd]')).toBeHidden();
  await ed.locator('#mdesc_x').fill('Cake at eight');
  await tab('q').click();
  await expect(ed.locator('#mdesc_t')).toBeHidden();
  await expect(ed.locator('.mqm-r')).toHaveCount(2);
  await expect(ed.locator('.mqask.big')).toBeVisible();
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/editor-questions.png` });
  // Tapping a question opens it in a sheet; the meeting behind stays as it is. Rarely used settings fold into one line.
  await expect(ed.locator('.mqm-r .macts [data-mqedit]')).toHaveCount(0);
  await ed.locator('[data-mqedit]').first().click();
  const qd = page.locator('#qedlg');
  await expect(qd).toBeVisible();
  await expect(card.locator('#qeForm')).toHaveCount(0);
  await expect(qd.locator('#qe_sum')).toHaveText('This meeting · Everyone · optional');
  await expect(qd.locator('#qe_req')).toBeHidden();
  await qd.locator('.qe-more > summary').click();
  await qd.locator('label.sw:has(#qe_req)').click();
  await qd.locator('.qe-more > summary').click();
  await expect(qd.locator('#qe_sum')).toContainText('Required');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/question-sheet.png` });
  // ✕ asks before dropping changes; Cancel just drops them.
  page.once('dialog', (x) => x.dismiss());
  await qd.locator('[data-qedx]').click();
  await expect(qd).toBeVisible();
  // A missing title is said on top of the sheet.
  await qd.locator('#qe_label').fill('');
  await qd.locator('.qe-acts .primary').click();
  await expect(qd.locator('#toast')).toContainText('Type the question first');
  await qd.locator('[data-qecancel]').click();
  await expect(qd).toBeHidden();
  await expect(ed.locator('.mqm-r')).toHaveCount(2);
  await tab('d').click();
  await expect(ed.locator('#mdesc_x')).toHaveValue('Cake at eight');

  // In the invite: a popup with one list of switches; only this meeting's and general questions, the general ones folded.
  // Cancel drops the pick, Apply keeps it for the editor's Save.
  await expect(ed.locator('#minc_s')).toHaveText('Poll link');
  await ed.locator('[data-mincgo]').click();
  const dlg = page.locator('#incdlg'), inc = dlg.locator('.inc');
  const pick = (l) => inc.locator('.inc-row', { hasText: l }).locator('.sw');
  await pick('Comments').click();
  await dlg.locator('.dlg-f [data-incx]').click();
  await expect(ed.locator('#minc_s')).toHaveText('Poll link');
  await ed.locator('[data-mincgo]').click();
  await expect(inc.locator('[data-inccom]')).not.toBeChecked();
  await pick('Link to this poll').click();
  await expect(inc).toContainText('Starter for dinner');
  await expect(inc.locator('.inc-row', { hasText: 'Dietary needs' })).toBeHidden();
  await inc.locator('.inc-sec > summary').click();
  await expect(inc.locator('.inc-row', { hasText: 'Dietary needs' })).toBeVisible();
  await expect(inc).not.toContainText('Lunch only question');
  const row = inc.locator('.inc-row', { hasText: 'Starter for dinner' });
  await expect(row.locator('.inc-m')).toBeHidden();
  await row.locator('.sw').click();
  await row.locator('[data-incv="each"]').click();
  await pick('Who’s coming').click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/editor-invite.png` });
  await dlg.locator('[data-incok]').click();
  await expect(ed.locator('#minc_s')).toHaveText('Who’s coming, answers to 1 question');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await ed.locator('[data-mdescsave]:visible').click();
  await expect(page.locator('.toast').last()).toContainText('Saved');
  const after = await (await owner.request.get(`/api/polls/${id}`)).json();
  const ma = after.instance.meetings.find((m) => m.id === 'mtgA');
  const q1 = after.instance.questions.find((q) => q.label === 'Starter for dinner');
  expect(ma.inc).toEqual({ who: true, qs: [{ id: q1.id, each: true }], noLink: true });
  expect(ma.extra).toBe('Cake at eight');
  // The live answers fold under their own header on the card.
  await expect(card.locator('[data-mansopen="mtgA:ans"]')).toBeVisible();
  if (SHOTS) {
    await page.setViewportSize({ width: 1200, height: 900 });
    await card.locator('.macts [data-mdesc]').click();
    await card.screenshot({ path: `${SHOTS}/editor-desktop.png` });
    await page.setViewportSize({ width: 375, height: 812 });
    await page.evaluate(() => localStorage.setItem('lang', '"de"'));
    await page.reload();
    await tab('d').click();
    await card.locator('.macts [data-mdesc]').click();
    await card.screenshot({ path: `${SHOTS}/editor-de.png` });
    await card.locator('[data-mdesccancel]:visible').click();
    await card.screenshot({ path: `${SHOTS}/card-de.png` });
  }
  expect(errs).toEqual([]);
});

test('recurring poll: questions asked in a meeting stay in this round, and no pill says otherwise', async ({ browser, baseURL }) => {
  const owner = await browser.newContext({ hasTouch: true });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const headers = { origin: baseURL };
  const made = await owner.request.post('/api/polls', { headers, data: { title: 'Bandprobe', kind: 'series', unit: 'week', every: 1, firstStart: day(1), openDays: 2, answerMode: 'both', hourStart: 8, hourEnd: 24 } });
  expect(made.status(), await made.text()).toBe(201);
  const id = (await made.json()).id;
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
    meetings: [{ id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Probe im Keller' }],
    questions: [{ type: 'radio', label: 'Welche Songs proben wir?', options: [{ label: 'Set A' }, { label: 'Set B' }], link: { to: 'meetings', ids: ['mtgA'] } }, { type: 'yesno', label: 'Brauchst du eine Mitfahrgelegenheit?', link: { to: 'poll' } }] } });
  expect(put.status(), await put.text()).toBe(200);
  await owner.addInitScript(() => localStorage.setItem('lang', '"de"'));
  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/?p=${id}&tab=meetings`);
  const card = page.locator('[data-mtg="mtgA"]'), qd = page.locator('#qedlg');
  await card.locator('[data-mtabb="q"]').click();
  await card.locator('.macts [data-mdesc]').click();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/de-edit-questions.png` });
  await card.locator('[data-mqedit]').first().click();
  await expect(qd.locator('#qe_sum')).toContainText('nächste Runde wieder');
  const fits = () => qd.evaluate((d) => [...d.querySelectorAll('.dlg-h, .dlg-b, .qe-acts, .qe-acts .btn, .qe-mb')].every((e) => e.scrollWidth <= e.clientWidth + 1));
  expect(await fits()).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/de-sheet.png` });
  await qd.locator('.qe-more > summary').click();
  await expect(qd.locator('#qe_rep')).toBeChecked();
  expect(await fits()).toBe(true);
  if (SHOTS) { await qd.locator('.dlg-b').evaluate((e) => { e.scrollTop = 1e4; }); await page.screenshot({ path: `${SHOTS}/de-sheet-settings.png` }); }
  if (SHOTS) { await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; }); await page.screenshot({ path: `${SHOTS}/de-sheet-dark.png` }); await page.evaluate(() => { document.documentElement.dataset.theme = 'light'; }); }
  expect(await qd.evaluate((d) => { const b = d.querySelector('.dlg-b'); return b.scrollHeight - d.querySelector('#qeForm').offsetHeight; })).toBeLessThan(20);
  // The whole sheet stays usable with a list open near its end.
  await qd.locator('[data-qdd="who"] > summary').click();
  await expect(qd.locator('[data-qdd="who"] .ddp button').last()).toBeInViewport();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/de-sheet-who.png` });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(qd).toBeHidden();
  // A new one: not copied to the next round unless asked to.
  await card.locator('.mqask.big > summary').click();
  await card.locator('[data-mqnew="short"], [data-mqnew="text"], [data-mqnew="yesno"]').first().click();
  await expect(qd).toBeVisible();
  await qd.locator('#qe_label').fill('Kommst du mit dem Auto?');
  await qd.locator('.qe-acts .primary').click();
  await expect(qd).toBeHidden();
  await expect(card.locator('.mqm-r')).toHaveCount(2);
  const qs = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions;
  expect(qs.find((q) => q.label.startsWith('Kommst')).repeat).toBe(false);
  expect(qs.find((q) => q.label.startsWith('Welche')).repeat).not.toBe(false);
  await page.goto(`/?p=${id}&tab=questions`);
  await expect(page.locator('#questions')).toContainText('Brauchst du eine Mitfahrgelegenheit?');
  await expect(page.locator('#questions')).not.toContainText('Jede Runde');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (SHOTS) {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.goto(`/?p=${id}&tab=meetings`);
    await card.locator('[data-mtabb="q"]').click();
    await card.locator('.macts [data-mdesc]').click();
    await card.locator('[data-mqedit]').first().click();
    await page.screenshot({ path: `${SHOTS}/de-desktop.png` });
  }
  expect(errs).toEqual([]);
});
