// Anonymous questions and the questionnaire summary table (docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const G = { id: 'grpFeed1', type: 'group', label: 'How was it?', link: { to: 'poll' }, who: { mode: 'all' } };
const QS = [G,
  { type: 'rating', label: 'Food', icon: '🍽️', rating: { max: 5 }, anon: true, grp: G.id },
  { type: 'yesno', label: 'Again next year?', anon: true, grp: G.id },
  { type: 'radio', label: 'Best start', options: [{ label: '18:00' }, { label: '19:00' }], anon: true, grp: G.id },
  { type: 'long', label: 'What should we change?', anon: true, grp: G.id }];
const german = (c) => c.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });

async function setup(browser, baseURL) {
  const headers = { origin: baseURL }, owner = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E anonymous', kind: 'single', startDate: day(1), endDate: day(30) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: { questions: QS } });
  expect(r.status(), await r.text()).toBe(200);
  const qs = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions.filter((q) => q.type !== 'group');
  const q = (l) => qs.find((x) => x.label === l);
  const answer = async (name, food, again, start, text) => {
    const c = await browser.newContext();
    const a = { [q('Food').id]: food, [q('Again next year?').id]: { y: again }, [q('Best start').id]: [q('Best start').options[start].id], [q('What should we change?').id]: text };
    const res = await c.request.put(`/api/polls/${id}/instances/${iid}/form`, { headers, data: { name, extra: { a } } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  return { id, owner, answer };
}

test('anonymous: guests see the chip and note; nobody sees names; the summary table opens a question', async ({ browser, baseURL }) => {
  const x = await setup(browser, baseURL);
  // A guest before anyone answered: chip and note, in German, at phone width.
  const gc = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await quiet(gc); await german(gc);
  const gp = await gc.newPage(), gerr = watchErrors(gp);
  await gp.goto(`/?p=${x.id}&tab=questions`);
  const food = gp.locator('#questions .qrw', { hasText: 'Food' });
  await expect(food.locator('.qanon').first()).toContainText('Anonym');
  await expect(food.locator('.qanon-n')).toContainText('Niemand sieht');
  expect(await gp.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await gp.screenshot({ path: '.e2e-results/anon-guest-de.png' });

  // Two answers: the owner sees only "Results show once 3 people have answered".
  await x.answer('Mia', 5, true, 0, 'Music too loud');
  await x.answer('Ben', 4, true, 0, 'Nothing');
  const page = await x.owner.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${x.id}&tab=questions`);
  await expect(page.locator('#questions .qsum')).toHaveCount(0);
  await expect(page.locator('#questions .qanon-w').first()).toContainText('3 people');

  // Three: the summary table, no names anywhere.
  await x.answer('Cleo', 3, false, 1, 'nothing ');
  await page.reload();
  const sum = page.locator('#questions .qsum');
  await expect(sum).toBeVisible();
  await expect(sum.locator('.qsum-r')).toHaveCount(4);
  await expect(sum.locator('.qsum-r', { hasText: 'Food' }).locator('.qsum-v')).toHaveText('4.0');
  await expect(sum.locator('.qsum-r', { hasText: 'Again' }).locator('.qsum-v')).toHaveText('2/3');
  await expect(sum.locator('.qsum-r', { hasText: 'Best start' }).locator('.qsum-v')).toHaveText('18:00');
  await sum.locator('.qsum-r', { hasText: 'What should we change?' }).click();
  await expect(sum.locator('.qsum-dup')).toContainText('Nothing ×2');
  await expect(sum.locator('.qans li')).toHaveCount(1); // the two "Nothing" are the chip
  for (const n of ['Mia', 'Ben', 'Cleo']) await expect(page.locator('#questions')).not.toContainText(n);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.e2e-results/anon-summary.png', fullPage: true });

  // Show questions: the usual rows, still without names; and back.
  await sum.locator('[data-qgfull]').click();
  await expect(page.locator('#questions .qsum')).toHaveCount(0);
  await expect(page.locator('#questions .qrw', { hasText: 'Food' })).toBeVisible();
  for (const n of ['Mia', 'Ben', 'Cleo']) await expect(page.locator('#questions')).not.toContainText(n);
  await page.locator('[data-qgsum]').click();
  await expect(page.locator('#questions .qsum')).toBeVisible();
  expect([...gerr, ...errs]).toEqual([]);
});
