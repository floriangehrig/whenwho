// Costs tab: add costs in the sheet, see who owes whom, mark a payment as paid (docs/features/costs.md).
// CK_SHOTS=<dir> also saves screenshots (phone width, English and German) for a visual check.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const SHOTS = process.env.CK_SHOTS || '';

async function setup(browser, baseURL, { lang = 'en', phone = false } = {}) {
  const ctx = await browser.newContext({ locale: lang === 'de' ? 'de-DE' : 'en-GB', ...(phone ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } : {}) });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  await ctx.addInitScript((l) => { try { localStorage.setItem('lang', JSON.stringify(l)); } catch { /* blocked */ } }, lang);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const h = { origin: baseURL };
  const made = await (await page.request.post('/api/polls', { headers: h, data: { title: 'Lisbon weekend', kind: 'single', startDate: '2030-06-12', endDate: '2030-06-14' } })).json();
  const poll = await (await page.request.get(`/api/polls/${made.id}`)).json();
  const entries = Object.fromEntries(poll.dates.map((d) => [d, 'y']));
  const url = `/api/polls/${made.id}/instances/${poll.instance.id}/responses`;
  expect((await page.request.post(url, { headers: h, data: { entries } })).ok()).toBe(true);
  const guests = await browser.newContext();
  for (const name of ['Ben', 'Chloe']) expect((await guests.request.post(baseURL + url, { headers: h, data: { name, entries } })).ok()).toBe(true);
  await guests.close();
  await page.goto(`/?p=${made.id}`);
  return { ctx, page, errors, id: made.id };
}
async function addCost(page, { amount, title, mode }) {
  await page.locator('#costs [data-ck="add"]').click();
  const dlg = page.locator('#ckdlg');
  await expect(dlg).toBeVisible();
  await dlg.locator('#cf_amt').fill(amount);
  await dlg.locator('#cf_t').fill(title);
  if (mode) await dlg.locator(`[data-cf="mode"][data-v="${mode}"]`).click();
  return dlg;
}

test('owner adds costs, sees the settle-up and marks a payment paid', async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await setup(browser, baseURL);
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Costs' }).click();
  await expect(page.getByText('No costs yet.')).toBeVisible();

  // Split equally among the three who answered: each owes Olga 30.
  let dlg = await addCost(page, { amount: '90', title: 'Dinner' });
  await expect(dlg.locator('.ck-p.on')).toHaveCount(3);
  await expect(dlg.locator('[data-cs]').first()).toHaveText('£30.00'.replace('£', '€'));
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toBeHidden();
  const rows = page.locator('#costs .ck-row');
  await expect(rows).toHaveCount(2);
  await expect(page.locator('#costs .ck-chip.get')).toHaveText('You get €60.00');

  // Exact amounts that don't add up are refused in the sheet.
  dlg = await addCost(page, { amount: '10', title: 'Coffee', mode: 'exact' });
  await dlg.locator('[data-cw]').first().fill('4');
  await expect(dlg.locator('#cf_left')).toHaveText('€6.00 left to split');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg.locator('#cf_err')).toHaveText('The amounts must add up to the total');
  await dlg.locator('[data-cw]').nth(1).fill('3');
  await dlg.locator('[data-cw]').nth(2).fill('3');
  await expect(dlg.locator('#cf_left')).toHaveText('Adds up');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-en.png` });
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#costs .ck-it')).toHaveCount(2);
  if (SHOTS) await page.locator('#pane-costs').screenshot({ path: `${SHOTS}/tab-en-desktop.png` });

  // Mark the first payment paid: one row left, the list shows the payment.
  await rows.first().getByRole('button', { name: 'Mark paid' }).click();
  await expect(rows).toHaveCount(1);
  await expect(page.locator('#costs .ck-it .ck-ic.pay')).toHaveCount(1);
  await expect(page.locator('#tab-costs, [data-atab="costs"] .count')).toHaveText('2');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the Costs tab fits a phone in German', async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await setup(browser, baseURL, { lang: 'de', phone: true });
  await page.locator('[data-atab="costs"]').click();
  const dlg = await addCost(page, { amount: '1234,50', title: 'Ferienwohnung am Meer mit Blick' });
  await expect(dlg.locator('[data-cs]').first()).toHaveText('411,50 €');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/sheet-de-phone.png` });
  await dlg.getByRole('button', { name: 'Speichern' }).click();
  await expect(dlg).toBeHidden();
  await expect(page.locator('#costs .ck-row')).toHaveCount(2);
  // Nothing spills sideways at 375 px.
  const pane = await page.locator('#pane-costs').evaluate((e) => e.scrollWidth - e.clientWidth);
  expect(pane).toBeLessThanOrEqual(0);
  const over = await page.evaluate(() => [...document.querySelectorAll('#costs *')].filter((e) => {
    const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((e) => e.className));
  expect(over).toEqual([]);
  if (SHOTS) await page.locator('#pane-costs').screenshot({ path: `${SHOTS}/tab-de-phone.png` });
  expect(errors).toEqual([]);
  await ctx.close();
});
