// Guest pitch (docs/features/page-ux.md): signed-out people opening an invite get a short intro first (this poll, how it works, questions and to-dos, Home Screen where possible, sign-up), on every page load.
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

test('guest pitch: shows the poll, walks through, Skip lands on the poll, again on every visit', async ({ browser, baseURL }) => {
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
  // A computer that can't install the site: the Home Screen pages still show, on the iPhone's steps, before the account.
  await expect(dlg.locator('.pt-dots button')).toHaveCount(6);
  await page.keyboard.press('ArrowRight');
  await expect(dlg.locator('.pt-cta .pt-phone')).toBeVisible();
  await expect(dlg.locator('.pt-cta')).toContainText('Add when-who to your Home Screen');
  await page.keyboard.press('ArrowRight');
  await expect(dlg.locator('.pt-home [data-hsos="ios"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(dlg.locator('.pt-home .hs-ph')).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(dlg.locator('.pt-accs')).toBeVisible();
  await expect(dlg.locator('#pt_signup')).toBeVisible();
  await dlg.getByRole('button', { name: 'Go to the poll' }).click();
  await expect(dlg).toBeHidden();

  // The answer tour follows, without its own Welcome card.
  await expect(page.locator('#tourb')).toBeVisible();
  await expect(page.locator('#tourb')).not.toContainText('Welcome to when-who');
  await page.keyboard.press('Escape');

  // Again on every refresh and when coming back, also with the chat left open and on a device that saw it before.
  await page.evaluate((id) => { localStorage.setItem('pitch', '1'); localStorage.setItem('chatOpen:' + id, 'true'); }, owner.id);
  for (const again of [() => page.reload(), async () => { await page.goto('/'); await page.goto(`/?p=${owner.id}`); }]) {
    await again();
    await expect(dlg).toBeVisible();
    await dlg.getByRole('button', { name: 'Skip' }).click();
    await expect(dlg).toBeHidden();
  }
  // Only once per load, and the ? menu brings it back.
  await page.waitForTimeout(900);
  await expect(dlg).toBeHidden();
  await page.evaluate((id) => localStorage.removeItem('chatOpen:' + id), owner.id);
  await page.reload();
  await dlg.getByRole('button', { name: 'Skip' }).click();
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
  await expect(dlg.locator('.pt-dots button')).toHaveCount(6);
  // The animated call-to-action, then the steps.
  await dlg.locator('[data-ptgo="3"]').click();
  await expect(dlg.locator('.pt-cta')).toContainText('Add when-who to your Home Screen');
  await expect(dlg.locator('.pt-cta .pt-phone')).toBeVisible();
  await dlg.locator('.pt-cta').getByRole('button', { name: 'Show me how' }).click();
  const home = dlg.locator('.pt-home');
  await expect(home.locator('.hs-ph')).toBeVisible();            // the drawn iPhone
  await expect(home.locator('[data-hsos]')).toHaveCount(4);      // device picker, on this device
  await expect(home.locator('[data-hsos="ios"]')).toHaveAttribute('aria-pressed', 'true');
  // The drawing keeps its own left-aligned text (the pitch centres its own) and is shrunk without CSS zoom (Safari blows its labels up under zoom).
  expect(await home.locator('.hs-sh-h b').evaluate((b) => getComputedStyle(b).textAlign)).toMatch(/left|start/);
  expect(await home.locator('.hs-stage').evaluate((x) => getComputedStyle(x).zoom)).toBe('1');
  const [ph, cap] = [await home.locator('.hs-ph').boundingBox(), await home.locator('.hs-cap').boundingBox()];
  expect(ph.y + ph.height).toBeLessThanOrEqual(cap.y);
  // Another device's steps; kept when going back and forth.
  await home.locator('[data-hsos="android"]').click();
  await expect(home.locator('.hs-t')).toContainText('Chrome');
  await dlg.getByRole('button', { name: 'Back', exact: true }).last().click();
  await expect(dlg.locator('.pt-cta')).toBeVisible();
  await dlg.locator('.pt-f [data-ptgo="n"]').click();
  await expect(home.locator('[data-hsos="android"]')).toHaveAttribute('aria-pressed', 'true');
  await home.locator('[data-hsos="ios"]').click();
  await expect(home.locator('.hs-t')).toContainText('Share');
  await home.locator('[data-hsgo="n"]').click();
  await expect(home.locator('.hs-n')).toHaveText('2/5');

  // Last page: the sign-up form is in the page; the emailed code signs in and reloads this poll.
  await dlg.locator('.pt-f [data-ptgo="n"]').click();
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

test('guest pitch: not for signed-in people or deep links, also for guests who answered; German', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  // The owner (signed in) never sees it.
  const op = await owner.ctx.newPage();
  await op.addInitScript(() => localStorage.setItem('tour', JSON.stringify({ manage: 1 }))); // the owner's own tour stays away
  await op.goto(`/?p=${owner.id}`);
  await expect(op.getByText('E2E pitch picnic').first()).toBeVisible();
  await op.waitForTimeout(900);
  await expect(op.locator('#pitchdlg')).toHaveCount(0);
  // …but can play it from the ? menu: same pages, minus Create your account.
  await op.locator('.helpdd > summary').click();
  await op.locator('[data-pitch]').click();
  const od = op.locator('#pitchdlg');
  await expect(od).toBeVisible();
  await expect(od.locator('.pt-dots button')).toHaveCount(5);
  await expect(od.locator('.pt-accs')).toHaveCount(0);
  for (let k = 0; k < 4; k++) await od.getByRole('button', { name: 'Next' }).click();
  await od.getByRole('button', { name: 'Go to the poll' }).click();
  await expect(od).toBeHidden();

  // A guest who already answered on this device still gets it, without the invitation to answer.
  const g = await browser.newContext();
  const poll = await (await g.request.get(`/api/polls/${owner.id}`)).json();
  const r = await g.request.post(`/api/polls/${owner.id}/instances/${poll.instance.id}/responses`, {
    headers: { origin: baseURL }, data: { name: 'Gerd', entries: { [poll.dates[0]]: 'y' } } });
  expect(r.status()).toBe(201);
  const resp = await r.json();
  await g.addInitScript(([k, v]) => localStorage.setItem(k, v), [`resp:${owner.id}:${poll.instance.id}`, JSON.stringify({ id: resp.id, editKey: resp.editKey })]);
  const gp = await g.newPage();
  await gp.goto(`/?p=${owner.id}`);
  await expect(gp.locator('#pitchdlg')).toBeVisible();
  await expect(gp.locator('#pitchdlg')).not.toContainText('20 seconds');
  // A chat notification's link goes straight to the chat.
  await gp.goto(`/?p=${owner.id}&chat`);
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

test('guest pitch: Android starts on its own steps; the installed app has no Home Screen pages', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  const userAgent = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, isMobile: true, hasTouch: true, userAgent });
  const page = await ctx.newPage();
  await page.goto(`/?p=${owner.id}`);
  const dlg = page.locator('#pitchdlg');
  await dlg.locator('.pt-dots [data-ptgo="4"]').click();
  await expect(dlg.locator('.pt-home [data-hsos="android"]')).toHaveAttribute('aria-pressed', 'true');
  // Fits a small phone: nothing sticks out sideways.
  await expect.poll(() => dlg.locator('.pt-body').evaluate((b) => b.scrollWidth - b.clientWidth)).toBeLessThanOrEqual(0); // once it has slid in
  // The browser offers to install: both pages get Install now, and it opens the browser's prompt once.
  await page.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); window.prompts = 0;
    e.prompt = () => { window.prompts++; }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); });
  await dlg.locator('.pt-dots [data-ptgo="3"]').click();
  await dlg.locator('.pt-cta').getByRole('button', { name: 'Install now' }).click();
  expect(await page.evaluate(() => window.prompts)).toBe(1);
  await expect(dlg.locator('.pt-cta [data-hsinst]')).toHaveCount(0);
  await ctx.close();

  const app = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent });
  await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const ap = await app.newPage();
  await ap.goto(`/?p=${owner.id}`);
  await expect(ap.locator('#pitchdlg .pt-dots button')).toHaveCount(4);
  await expect(ap.locator('#pitchdlg .pt-cta')).toHaveCount(0);
  await app.close();
});

test('icon saved from a poll: opens that poll, and the intro goes on at Create an account', async ({ browser, baseURL }) => {
  const owner = await makePoll(browser, baseURL);
  const size = { viewport: { width: 375, height: 667 } };
  // In the browser the page points at a manifest that starts at this poll.
  const ctx = await browser.newContext(size);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`/?p=${owner.id}`);
  await expect(page.locator('#pitchdlg')).toBeVisible();
  const href = await page.locator('link[rel=manifest]').getAttribute('href');
  expect(href).toBe(`/api/manifest?p=${owner.id}`);
  const start = (await (await page.request.get(href)).json()).start_url;
  // The address the icon opens, in a normal browser: nothing special, and it cleans up.
  await page.goto(start);
  await expect(page.locator('#pitchdlg .pt-s').nth(0)).toBeVisible();
  expect(new URL(page.url()).search).toBe(`?p=${owner.id}`);
  expect(errors).toEqual([]);
  await ctx.close();

  // The installed app has its own storage: nothing carries over but that address.
  const app = await browser.newContext(size);
  await app.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  const ap = await app.newPage();
  const appErrors = watchErrors(ap);
  const dlg = ap.locator('#pitchdlg');
  const onAccount = async () => {
    await expect(dlg.locator('.pt-accs')).toBeVisible();
    await expect(dlg.locator('#pt_signup')).toBeVisible();
    await expect(dlg.locator('.pt-dots button').nth(3)).toHaveClass('on');
    expect(new URL(ap.url()).search).toBe(`?p=${owner.id}`);
  };
  await ap.goto(start);
  await onAccount();
  await ap.reload();
  await onAccount();
  await dlg.getByRole('button', { name: 'Go to the poll' }).click();
  await expect(ap.getByText('E2E pitch picnic').first()).toBeVisible();
  // Another invite opened in the app starts from the beginning.
  const other = await makePoll(browser, baseURL);
  await ap.goto(`/?p=${other.id}`);
  await expect(dlg.locator('.pt-s').nth(0)).toBeVisible();
  expect(appErrors).toEqual([]);
  await app.close();

  // Signed in: the icon opens the home page, and one saved from a poll does too.
  const mine = await owner.ctx.newPage();
  await mine.goto(`/?p=${owner.id}`);
  await expect(mine.locator('link[rel=manifest]')).toHaveAttribute('href', '/manifest.webmanifest');
  await mine.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await mine.goto(start);
  await expect.poll(() => new URL(mine.url()).search).toBe('');
  await mine.close();
});

test('guest tour: Add to Home Screen comes right before Create an account, with the device guide on top', async ({ browser, baseURL }) => {
  test.setTimeout(90_000);
  const owner = await makePoll(browser, baseURL);
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
  await ctx.addInitScript(() => { localStorage.setItem('pitch', '"off"'); localStorage.setItem('tour', '{"answer":1}'); });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`/?p=${owner.id}`);
  await expect(page.getByText('E2E pitch picnic').first()).toBeVisible();
  await page.locator('.helpdd > summary').click();
  await page.locator('[data-tour]').first().click();
  const b = page.locator('#tourb');
  await expect(b).toBeVisible();
  // Click through to it (steps whose element isn't there are skipped).
  const title = b.locator('h3');
  for (let k = 0; k < 40 && !(await b.locator('.tour-art').count()); k++) {
    const was = await title.textContent();
    await b.locator('[data-tourgo="1"]').click();
    await expect(title).not.toHaveText(was, { timeout: 15000 });
  }
  await expect(b).toContainText('Add when-who to your Home Screen');
  await expect(b.locator('.pt-phone')).toBeVisible();
  await b.getByRole('button', { name: 'Show me how' }).click();
  const guide = page.locator('#hsdlg');
  await expect(guide).toBeVisible();
  await expect(guide.locator('[data-hsos="ios"]')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');       // closes the guide only
  await expect(guide).toBeHidden();
  await expect(b).toContainText('Add when-who to your Home Screen');
  await b.locator('[data-tourgo="1"]').click();
  await expect(title).toHaveText('Create an account (optional)');
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
