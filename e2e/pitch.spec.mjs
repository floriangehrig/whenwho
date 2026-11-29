// Guest pitch (docs/features/page-ux.md): signed-out people opening an invite get a short intro first (this poll, how it works, questions and to-dos, Home Screen where possible, sign-up), once per device.
import { expect, test } from '@playwright/test';
import { signIn, watchErrors } from './helpers.mjs';
import { MAIL_PORT } from './serve-ports.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

// One owner for all three tests: sign-in codes are rate-limited per IP, and the other specs need theirs.
let OWNER = null;
async function makePoll(browser, baseURL) {
  if (!OWNER) { OWNER = await browser.newContext(); await signIn(OWNER, baseURL, 'Olga'); }
  const made = await OWNER.request.post('/api/polls', { headers: { origin: baseURL },
    data: { title: 'E2E pitch picnic', description: 'Bring a blanket', kind: 'single', startDate: day(1), endDate: day(5), deadline: day(3) } });
  expect(made.status()).toBe(201);
  const { id } = await made.json();
  const { instance } = await (await OWNER.request.get(`/api/polls/${id}`)).json();
  const q = await OWNER.request.patch(`/api/polls/${id}/instances/${instance.id}`, { headers: { origin: baseURL },
    data: { questions: [{ type: 'short', label: 'Any food allergies?', req: true }, { type: 'signup', label: 'Who brings what?', options: [{ label: 'Lemonade' }] }] } });
  expect(q.status()).toBe(200);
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
  // Page 3: this poll's own questions and to-dos, and the Your part strip.
  await page.keyboard.press('ArrowRight');
  const qs = dlg.locator('.pt-qs');
  await expect(qs).toContainText('Any food allergies?');
  await expect(qs.locator('.pt-req')).toHaveCount(1);
  await expect(qs).toContainText('Lemonade');
  await expect(qs.locator('.pt-ex')).toHaveCount(0);
  await expect(qs.locator('.pt-st')).toHaveText(['Availability', 'Questions', 'To-dos']);
  await expect(qs.locator('.pt-pn')).toHaveText('3 of 3 done', { timeout: 6000 });
  // A desktop-sized browser that can't install the site: no Home Screen page, so 4 pages and the next one is the account.
  await expect(dlg.locator('.pt-dots button')).toHaveCount(4);
  await page.keyboard.press('ArrowRight');
  await expect(dlg.locator('.pt-accs')).toBeVisible();
  await expect(dlg.locator('#pt_signup')).toBeVisible();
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

test('guest pitch: iPhone gets its Home Screen steps; signing up in the page lands on the poll signed in', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`/?p=${owner.id}`);
  const dlg = page.locator('#pitchdlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('.pt-dots button')).toHaveCount(5);
  await dlg.locator('[data-ptgo="3"]').click();
  const home = dlg.locator('.pt-home');
  await expect(home).toContainText('Add when-who to your Home Screen');
  await expect(home.locator('.hs-ph')).toBeVisible();            // the drawn iPhone
  await expect(home.locator('[data-hsos]')).toHaveCount(0);      // no device picker
  await expect(home.locator('.hs-t')).toContainText('Share');
  await home.locator('[data-hsgo="n"]').click();
  await expect(home.locator('.hs-n')).toHaveText('2/5');

  // Last page: the sign-up form is in the page; the emailed code signs in and reloads this poll.
  await dlg.locator('[data-ptgo="n"]').click();
  const email = `pitch-${Date.now()}@example.com`;
  await dlg.locator('#pt_su_name').fill('Pia');
  await dlg.locator('#pt_su_email').fill(email);
  await dlg.getByRole('button', { name: 'Create account' }).click();
  await expect(dlg.locator('.pt-acc .verifyf')).toBeVisible();
  await expect(dlg.locator('.pt-acc .si_to')).toHaveText(email);
  const mail = await (await fetch(`http://localhost:${MAIL_PORT}/last?to=${encodeURIComponent(email)}`)).json();
  const code = String(mail.text || mail.html || '').match(/\b(\d{3}\s?\d{3})\b/)[1].replace(/\s/g, '');
  await dlg.locator('#pt_code').fill(code);
  await dlg.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('.appbar .dd.me')).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`p=${owner.id}`));
  await expect(page.locator('#pitchdlg')).toHaveCount(0);
  expect((await (await ctx.request.get('/api/me')).json()).user.name).toBe('Pia');
  expect(errors, errors.join('\n')).toEqual([]);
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
