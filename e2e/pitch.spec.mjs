// Guest pitch (docs/features/page-ux.md): signed-out people opening an invite get a three-slide intro first, once per device.
import { expect, test } from '@playwright/test';
import { signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// One owner for all three tests: sign-in codes are rate-limited per IP, and the other specs need theirs.
let OWNER = null;
async function makePoll(browser, baseURL) {
  if (!OWNER) { OWNER = await browser.newContext(); await signIn(OWNER, baseURL, 'Olga'); }
  const made = await OWNER.request.post('/api/polls', { headers: { origin: baseURL },
    data: { title: 'E2E pitch picnic', description: 'Bring a blanket', kind: 'single', startDate: day(1), endDate: day(5), deadline: day(3) } });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  return { ctx: OWNER, id };
}
test.afterAll(async () => { if (OWNER) await OWNER.close(); OWNER = null; });

test('guest pitch: shows the poll, walks through, Skip lands on the poll, once per device', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`/?p=${owner.id}`);

  const dlg = page.locator('#pitchdlg');
  await expect(dlg).toBeVisible();
  const s1 = dlg.locator('.pt-s').nth(0);
  await expect(s1).toContainText('E2E pitch picnic');
  await expect(s1).toContainText('Bring a blanket');
  await expect(s1).toContainText('Olga invited you');
  await expect(s1.locator('.pt-d')).toHaveCount(5);
  // The guest tour waits while the pitch is open.
  await page.waitForTimeout(900);
  await expect(page.locator('#tourb')).toHaveCount(0);

  await dlg.getByRole('button', { name: 'Next' }).click();
  await expect(dlg.locator('.pt-s').nth(1)).toBeVisible();
  await expect(dlg.locator('.pt-how li')).toHaveCount(3);
  await page.keyboard.press('ArrowRight');
  await expect(dlg.getByRole('button', { name: 'Create free account' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Go to the poll' }).click();
  await expect(dlg).toBeHidden();

  // The answer tour follows, without its own Welcome card.
  await expect(page.locator('#tourb')).toBeVisible();
  await expect(page.locator('#tourb')).not.toContainText('Welcome to when-who');
  await page.keyboard.press('Escape');

  // Once per device: not again after a reload, but the ? menu brings it back.
  await page.reload();
  await expect(page.getByText('E2E pitch picnic').first()).toBeVisible();
  await page.waitForTimeout(900);
  await expect(dlg).toBeHidden();
  await page.locator('.helpdd > summary').click();
  await page.locator('[data-pitch]').click();
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Skip' }).click();
  await expect(dlg).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('guest pitch: Create account opens sign-up', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`/?p=${owner.id}`);
  const dlg = page.locator('#pitchdlg');
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-ptgo="2"]').click();
  await dlg.getByRole('button', { name: 'Create free account' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#signup-form')).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page.locator('#tourb')).toHaveCount(0);
  await ctx.close();
});

test('guest pitch: not for signed-in people or guests who already answered; German', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  // The owner (signed in) never sees it.
  const op = await owner.ctx.newPage();
  await op.goto(`/?p=${owner.id}`);
  await expect(op.getByText('E2E pitch picnic').first()).toBeVisible();
  await op.waitForTimeout(900);
  await expect(op.locator('#pitchdlg')).toHaveCount(0);

  // A guest who already answered on this device.
  const g = await browser.newContext();
  const poll = await (await g.request.get(`/api/polls/${owner.id}`)).json();
  const r = await g.request.post(`/api/polls/${owner.id}/instances/${poll.instance.id}/responses`, {
    headers: { origin: baseURL }, data: { name: 'Gerd', entries: { [poll.dates[0]]: 'y' } } });
  expect(r.status()).toBe(201);
  const resp = await r.json();
  await g.addInitScript(([k, v]) => localStorage.setItem(k, v), [`resp:${owner.id}:${poll.instance.id}`, JSON.stringify({ id: resp.id, editKey: resp.editKey })]);
  const gp = await g.newPage();
  await gp.goto(`/?p=${owner.id}`);
  await expect(gp.getByText('E2E pitch picnic').first()).toBeVisible();
  await gp.waitForTimeout(900);
  await expect(gp.locator('#pitchdlg')).toHaveCount(0);

  // German.
  const de = await browser.newContext({ locale: 'de-DE' });
  await de.addInitScript(() => localStorage.setItem('lang', 'de'));
  const dp = await de.newPage();
  await dp.goto(`/?p=${owner.id}`);
  await expect(dp.locator('#pitchdlg')).toContainText('Olga hat dich eingeladen');
  await expect(dp.locator('#pitchdlg')).toContainText('Weiter');
  await g.close(); await de.close();
});
