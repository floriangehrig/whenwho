// Questions tab: one place per question. Form, then its result with a pen; organisers see both together (docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const WEEK0 = '2001-01-01'; // weekly polls: the date only picks the weekday
const radio = (label, o = {}) => ({ type: 'radio', label, options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'poll' }, ...o });

async function setup(browser, baseURL, questions, more = {}, poll = { kind: 'single', startDate: day(1), endDate: day(60) }) {
  const headers = { origin: baseURL }, owner = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E merged', ...poll } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const patch = async (data) => { const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data }); expect(r.status(), await r.text()).toBe(200); };
  await patch({ questions, ...more });
  const qs = async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions;
  const rows = async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).form.rows;
  // An answer of someone else, so counts could show.
  const other = async (a) => { const c = await browser.newContext(); const r = await c.request.put(`/api/polls/${id}/instances/${iid}/form`, { headers, data: { name: 'Mia', extra: { a, add: {} } } }); expect(r.ok(), await r.text()).toBe(true); };
  const guest = async (name = 'Gus', width = 375) => {
    const c = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
    await quiet(c);
    const page = await c.newPage(), errs = watchErrors(page);
    await page.goto(`/?p=${id}&tab=questions`);
    if (name) await page.locator('#fq_name').fill(name);
    return { page, errs, row: (l) => page.locator('#questions .qrw', { hasText: l }) };
  };
  return { id, owner, patch, qs, rows, other, guest };
}
const openRow = async (row) => { const h = row.locator('[data-qopen]'); if (await h.getAttribute('aria-expanded') !== 'true') await h.click(); };

test('questions: form without counts, then the result with a pen; Update and Cancel', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [radio('Starter'), { type: 'short', label: 'Note', link: { to: 'poll' } }]);
  const [st] = await x.qs();
  await x.other({ [st.id]: [st.options[1].id] });
  const { page, errs, row } = await x.guest('');
  await expect(page.locator('[data-qview]')).toHaveCount(0);
  const s = row('Starter');
  await expect(s.locator('[data-qpick]')).toHaveCount(2);
  await expect(s.locator('.qn')).toHaveCount(0); // no counts before answering
  await expect(page.locator('.qsave')).toHaveCount(0);

  // A guest needs a name first.
  await s.locator('[data-qpick]').first().click();
  await s.locator('[data-qnext]').click();
  await expect(page.locator('.toast').last()).toContainText('Enter your name first');
  await expect(s.locator('[data-qpick]')).toHaveCount(2);
  await page.locator('#fq_name').fill('Gus');
  await s.locator('[data-qnext]').click();

  // The result includes my vote, the row stays open and the next one opens.
  await expect(s.locator('.qmine')).toContainText('You: Soup');
  await expect(s.locator('[data-qpick]')).toHaveCount(0);
  await expect(s.locator('.qn')).toHaveText(['1', '1']);
  await expect(row('Note').locator('[data-qtext]')).toBeVisible();
  await page.reload();
  await expect(s.locator('.qmine')).toContainText('You: Soup');

  // A draft elsewhere survives Cancel.
  await openRow(row('Note'));
  await row('Note').locator('[data-qtext]').fill('my draft');
  await s.locator('[data-qchg]').click();
  await expect(s.locator('[data-qpick]').first()).toBeFocused();
  await expect(s.locator('.qn')).toHaveCount(0);
  await s.locator('[data-qpick]').nth(1).click();
  await s.locator('[data-qchgx]').click();
  await expect(s.locator('.qmine')).toContainText('You: Soup');
  await expect(page.locator('.qsave')).toBeVisible();
  await openRow(row('Note'));
  await expect(row('Note').locator('[data-qtext]')).toHaveValue('my draft');

  // Update sends the change (and the draft).
  await s.locator('[data-qchg]').click();
  await s.locator('[data-qpick]').nth(1).click();
  await s.locator('.qrw-a [data-qsend]').click();
  await expect(s.locator('.qmine')).toContainText('You: Salad');
  await expect(s.locator('.qn')).toHaveText(['0', '2']);
  await expect(row('Note').locator('.qmine')).toContainText('my draft');
  await expect(page.locator('.qsave')).toHaveCount(0);
  expect((await x.rows()).find((r) => r.name === 'Gus').extra[st.id]).toEqual([st.options[1].id]);

  // Removing my answers brings the forms back.
  page.on('dialog', (d) => d.accept());
  await page.locator('.qas [data-qdelmine]').click();
  await expect(page.locator('.qmine')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(errs).toEqual([]);
});

test('questions: every type turns into its result', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [{ ...radio('Drop'), type: 'select' }, { ...radio('Many'), type: 'check' }, { type: 'rating', label: 'Stars', rating: { max: 5 }, link: { to: 'poll' } },
    { type: 'short', label: 'Shorty', link: { to: 'poll' } }, { type: 'yesno', label: 'Lift', link: { to: 'poll' } }]);
  const [drop] = await x.qs();
  const { page, errs, row } = await x.guest();
  await row('Drop').locator('select.qsel').selectOption(drop.options[0].id);
  await row('Drop').locator('[data-qnext]').click();
  await expect(row('Drop').locator('.qmine')).toContainText('Soup');
  await row('Many').locator('[data-qpick]').nth(0).click();
  await row('Many').locator('[data-qpick]').nth(1).click();
  await row('Many').locator('[data-qnext]').click();
  await expect(row('Many').locator('.qmine')).toContainText('Soup, Salad');
  await row('Stars').locator('[data-qrate]').nth(3).click();
  await row('Stars').locator('[data-qnext]').click();
  await expect(row('Stars').locator('.qravg')).toContainText('4.0');
  await row('Shorty').locator('[data-qtext]').fill('hello');
  await row('Shorty').locator('[data-qnext]').click();
  await expect(row('Shorty').locator('.qans')).toContainText('hello');
  await row('Lift').locator('[data-qyn]').first().click();
  await row('Lift').locator('[data-qnext]').click();
  await expect(row('Lift').locator('.qn').first()).toHaveText('1');
  await expect(page.locator('.qmine')).toHaveCount(5);
  expect(errs).toEqual([]);
});

test('questions: an unsent answer stays a form while a required one is empty', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [radio('First'), radio('Must', { req: true })]);
  const { page, errs, row } = await x.guest();
  await row('First').locator('[data-qpick]').first().click();
  await expect(row('First').locator('[data-qnext]')).toHaveText('Next');
  await row('First').locator('[data-qnext]').click();
  await expect(row('First').locator('.qmine')).toHaveCount(0);
  await expect(row('First')).toContainText('You: Soup');
  await row('Must').locator('[data-qpick]').first().click();
  await row('Must').locator('[data-qnext]').click();
  await expect(page.locator('.qmine')).toHaveCount(2);
  expect(errs).toEqual([]);
});

test('questions: organisers see controls and everyone’s answers together', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [radio('Starter'), { type: 'short', label: 'Note', link: { to: 'poll' } }]);
  const [st, note] = await x.qs();
  await x.other({ [st.id]: [st.options[1].id], [note.id]: 'from Mia' });
  const page = await x.owner.newPage(), errs = watchErrors(page), row = (l) => page.locator('#questions .qrw', { hasText: l });
  await page.goto(`/?p=${x.id}&tab=questions`);
  await openRow(row('Starter'));
  await expect(row('Starter').locator('.qn')).toHaveText(['0', '1']);
  await row('Starter').locator('[data-qpick]').first().click();
  await page.locator('.qsave [data-qsend]').click();
  await expect(page.locator('.toast').last()).toContainText('Answers sent');
  await openRow(row('Starter'));
  await expect(row('Starter').locator('[data-qpick]')).toHaveCount(2); // never flips
  await expect(row('Starter').locator('.qn')).toHaveText(['1', '1']);
  await expect(page.locator('.qmine, [data-qchg]')).toHaveCount(0);
  await openRow(row('Note'));
  await expect(row('Note').locator('[data-qtext]')).toBeVisible();
  await expect(row('Note').locator('.qans')).toContainText('from Mia');
  // Edit question is in the menu only.
  await expect(row('Note').locator('.macts > [data-qedit]')).toHaveCount(0);
  await row('Note').locator('.qmore summary').click();
  await row('Note').locator('.qmore [data-qedit]').click();
  await expect(page.locator('#qeForm')).toBeVisible();
  expect(errs).toEqual([]);
});

test('questions: closed and organiser-only questions', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [radio('Shut'), radio('Secret', { vis: 'owner' })]);
  const [shut, secret] = await x.qs();
  await x.other({ [shut.id]: [shut.options[0].id], [secret.id]: [secret.options[0].id] });
  const qs = await x.qs();
  await x.patch({ questions: qs.map((q) => (q.id === shut.id ? { ...q, closed: true } : q)) });
  const { page, errs, row } = await x.guest();
  await expect(row('Shut').locator('[data-qpick]')).toHaveCount(0);
  await expect(row('Shut').locator('.qn').first()).toHaveText('1');
  await expect(row('Shut').locator('[data-qchg]')).toHaveCount(0);

  await openRow(row('Secret'));
  await row('Secret').locator('[data-qpick]').first().click();
  await row('Secret').locator('[data-qnext]').click();
  await expect(row('Secret').locator('.qmine')).toContainText('Soup');
  await expect(row('Secret').locator('.qn, .qopt')).toHaveCount(0);
  await expect(row('Secret')).toContainText('Only the organiser sees the answers');

  expect(errs).toEqual([]);
});

test('questions: per date, the answered date shows its result, another one its form', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL, [radio('Each', { link: { to: 'meetings', ids: ['mtgA'], each: true } })],
    { meetings: [{ id: 'mtgA', date: WEEK0, start: 19, end: 22, participants: 'all', title: 'Choir', repeat: { every: 1, from: day(2), until: day(40) } }] }, { kind: 'weekly' });
  const { page, errs, row } = await x.guest();
  await openRow(row('Each'));
  await row('Each').locator('[data-qpick]').first().click();
  await page.locator('.qsave [data-qsend]').click();
  await expect(row('Each').locator('.qmine')).toContainText('Soup');
  await row('Each').locator('select.qdsel').selectOption({ index: 1 });
  await expect(row('Each').locator('[data-qpick]')).toHaveCount(2);
  await row('Each').locator('select.qdsel').selectOption({ index: 0 });
  await expect(row('Each').locator('.qmine')).toContainText('Soup');
  expect(errs).toEqual([]);
});
