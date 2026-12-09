// Packing lists (Everyone items) and the Lists tab (docs/features/todos.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const LIST = { type: 'signup', label: 'Packing list', icon: '🧳', link: { to: 'poll' }, options: [
  { label: 'Rain jacket', each: true, section: 'Clothes' }, { label: 'Hiking boots', each: true, section: 'Clothes' },
  { label: 'First-aid kit', slots: 1, section: 'Shared gear' }] };
const ASK = { type: 'radio', label: 'Where to?', link: { to: 'poll' }, options: [{ label: 'Lake' }, { label: 'Hills' }] };
const german = (c) => c.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });

test('packing list: a guest ticks Everyone items in the Lists tab; questions stay in Questions', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL }, owner = await browser.newContext({ viewport: { width: 1100, height: 900 } });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E trip', kind: 'single', startDate: day(1), endDate: day(30) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: { questions: [ASK, LIST] } });
  expect(r.status(), await r.text()).toBe(200);

  const gc = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await quiet(gc); await german(gc);
  const page = await gc.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}&tab=lists`);
  const nav = page.locator('.atabs');
  await expect(nav.locator('[data-atab="lists"]')).toContainText('Listen');
  await expect(page.locator('#pane-lists #questions .ws-h h2')).toHaveText('Listen');
  const jacket = page.locator('#pane-lists .qopt.tk', { hasText: 'Rain jacket' });
  await expect(page.locator('#pane-lists .tk-sh').first()).toContainText('Bringen alle mit');
  await page.locator('#fq_name').fill('Gus');
  await jacket.locator('[data-qtask="done"]').click();
  await expect(jacket).toHaveClass(/packed/);
  await expect(jacket.locator('.tk-pn')).toHaveAttribute('title', /^1 von/);
  await expect(page.locator('#pane-lists')).toContainText('Deine Tasche 1 von 2');
  // The one-person item still works as before.
  await page.locator('#pane-lists .qopt.tk', { hasText: 'First-aid kit' }).locator('[data-qtask="claim"]').click();
  await expect(page.locator('#ltabn')).toHaveText('1');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.e2e-results/packing-guest-de.png', fullPage: true });
  // Questions keeps only the question.
  await nav.locator('[data-atab="questions"]').click();
  await expect(page.locator('#pane-questions #questions')).toContainText('Where to?');
  await expect(page.locator('#pane-questions #questions')).not.toContainText('Rain jacket');
  // Unticking takes it out again.
  await nav.locator('[data-atab="lists"]').click();
  await jacket.locator('[data-qtask="undone"]').click();
  await expect(jacket).not.toHaveClass(/packed/);
  expect(errs).toEqual([]);
});

test('packing list: the owner adds the built-in preset and sets People needed to Everyone', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL }, owner = await browser.newContext({ viewport: { width: 375, height: 800 }, hasTouch: true });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E pack', kind: 'single', startDate: day(1), endDate: day(30) } })).json();
  const page = await owner.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}&tab=questions`);
  await page.locator('.qaskdd > summary').first().click();
  await page.locator('[data-qprsadd]').first().click();
  await page.locator('[data-psrow="b_pack"]').click();
  await page.locator('[data-psuse="b_pack"]').click();
  // The list lands in the Lists tab, with Everyone items and sections.
  await expect(page.locator('.atabs [data-atab="lists"]')).toBeVisible();
  await page.locator('.atabs [data-atab="lists"]').click();
  await expect(page.locator('#pane-lists .qopt.tk.each')).toHaveCount(10);
  await expect(page.locator('#pane-lists')).toContainText('First-aid kit');
  const g = async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.questions.find((q) => q.type === 'signup');
  const q0 = await g();
  expect(q0.options.find((o) => o.label === 'Rain jacket')).toMatchObject({ each: true, section: 'Clothes' });
  expect(q0.options.find((o) => o.label === 'Speaker')).toMatchObject({ slots: 1 });

  // Editor: Speaker → Everyone.
  await page.locator(`[data-qcard="${q0.id}"] .qmore > summary`).first().click();
  await page.locator(`[data-qcard="${q0.id}"] [data-qedit]`).first().click();
  const sp = q0.options.find((o) => o.label === 'Speaker');
  await page.locator(`[data-qeos="${sp.id}"]`).selectOption('each');
  await page.locator('#qeForm .qe-acts .btn.primary').first().click();
  await expect.poll(async () => (await g()).options.find((o) => o.label === 'Speaker').each).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  expect(errs).toEqual([]);
});
