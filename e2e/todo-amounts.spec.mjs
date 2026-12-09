// To-do amounts (docs/features/todos.md → Amounts, A1–A4): at phone width in German the owner sets "2 per person" on an item in the list
// editor; the list shows the total for the people in the list, "2 pro Person" and, with two people needed, what each brings.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const german = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });
const LIST = { type: 'signup', label: 'Grillen', link: { to: 'poll' }, options: [{ label: 'Brötchen', amt: 20, slots: 2 }, { label: 'Bier' }, { label: 'Kohle' }] };

test('amount per item: set in the editor, shown on the list (375px, German)', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const vp = { viewport: { width: 375, height: 812 }, hasTouch: true };
  const owner = await browser.newContext(vp);
  await signIn(owner, baseURL, 'Olga'); await quiet(owner); await german(owner);
  const poll = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E amounts', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const g = await (await owner.request.get(`/api/polls/${poll.id}`)).json();
  expect((await owner.request.patch(`/api/polls/${poll.id}/instances/${g.instance.id}`, { headers, data: { questions: [LIST] } })).status()).toBe(200);

  // Two guests take something, so the list has people to count.
  for (const name of ['Gus', 'Ida']) {
    const c = await browser.newContext(vp); await quiet(c); await german(c);
    const gp = await c.newPage();
    await gp.goto(`/?p=${poll.id}&tab=lists`);
    await gp.locator('#fq_name').fill(name);
    await gp.locator('.qopt.tk', { hasText: 'Kohle' }).locator('[data-qtask="claim"]').click();
    await expect(gp.locator('.qopt.tk', { hasText: 'Kohle' })).toHaveClass(/\bon\b/);
    await c.close();
  }

  const page = await owner.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${poll.id}&tab=lists`);
  const row = (l) => page.locator('.qopt.tk', { hasText: l });
  // A1 an amount in total shows as a chip; with 2 people needed, what each brings.
  await expect(row('Brötchen').locator('.tk-am')).toHaveText('20');
  await expect(row('Brötchen').locator('.tk-sub')).toContainText('je 10');

  // A2 the editor: # chip → 2, Flaschen, Pro Person, Fertig → Save.
  const card = page.locator('.ls-card', { hasText: 'Grillen' });
  await card.locator('.qmore > summary').click();
  await card.locator('.qmore [data-qedit]').click();
  const f = page.locator('#qeForm');
  const bier = f.locator('.qeopt.tkr', { has: page.locator('[data-qeo]').and(page.locator('[value="Bier"]')) });
  await bier.locator('.tk-amd > summary').click();
  const box = bier.locator('.tk-amp');
  await expect(box).toBeVisible();
  await box.locator('[data-qeastep="1"]').click();
  await box.locator('[data-qeastep="1"]').click();
  await box.locator('[data-qeau]').fill('Flaschen');
  await box.locator('[data-qeap][data-v="1"]').click();
  await expect(bier.locator('.tk-amd > summary')).toContainText('2 Flaschen / Pers.');
  await expect(box.locator('.tk-amres')).toContainText('Leute in dieser Liste');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await box.locator('[data-qeaok]').click();
  await expect(box).toBeHidden();
  await f.locator('.qe-acts .primary').click();

  // A3 saved; the list shows 2 × the people in the list and "2 pro Person".
  const g2 = await (await owner.request.get(`/api/polls/${poll.id}`)).json();
  const q = g2.instance.questions.find((x) => x.type === 'signup');
  expect(q.options.find((o) => o.label === 'Bier')).toMatchObject({ amt: 2, unit: 'Flaschen', per: true });
  const N = g2.form.crowd[q.id];
  expect(N).toBeGreaterThanOrEqual(2);
  await expect(row('Bier').locator('.tk-am')).toHaveText(`${2 * N} Flaschen`);
  await expect(row('Bier').locator('.tk-sub')).toContainText('2 pro Person');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  if (process.env.SHOT) await page.locator('.ls-card').screenshot({ path: process.env.SHOT });

  // A4 Keine Menge takes it off again.
  await card.locator('.qmore > summary').click();
  await card.locator('.qmore [data-qedit]').click();
  await bier.locator('.tk-amd > summary').click();
  if (process.env.SHOT2) await page.waitForTimeout(500), await page.screenshot({ path: process.env.SHOT2 });
  await bier.locator('[data-qeaclr]').click();
  await expect(bier.locator('.tk-amd > summary')).not.toHaveClass(/\bon\b/);
  await f.locator('.qe-acts .primary').click();
  await expect(row('Bier').locator('.tk-am')).toHaveCount(0);
  expect(errs).toEqual([]);
});
