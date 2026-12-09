// Costs tab: add costs in the sheet, see who owes whom, mark a payment as paid (docs/features/costs.md).
// CK_SHOTS=<dir> also saves screenshots (phone width, English and German) for a visual check.
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const SHOTS = process.env.CK_SHOTS || '';

async function setup(browser, baseURL, { lang = 'en', phone = false, dark = false } = {}) {
  const ctx = await browser.newContext({ locale: lang === 'de' ? 'de-DE' : 'en-GB', ...(phone ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } : {}) });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  await ctx.addInitScript(([l, d]) => { try { localStorage.setItem('lang', JSON.stringify(l)); if (d) localStorage.setItem('theme', '"dark"'); } catch { /* blocked */ } }, [lang, dark]);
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

test('owner adds costs, sees the settle-up, marks a payment paid and changes its date', async ({ browser, baseURL }) => {
  const { ctx, page, errors, id } = await setup(browser, baseURL);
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

  // Change the date of the payment afterwards: the sheet has a When field, and the date is kept.
  await page.locator('#costs .ck-it:has(.ck-ic.pay)').click();
  dlg = page.locator('#ckdlg');
  await expect(dlg.locator('#cf_on')).toHaveValue(new Date().toISOString().slice(0, 10));
  await dlg.locator('#cf_on').fill('2026-03-02');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toBeHidden();
  const paid = (await (await page.request.get(`/api/polls/${id}/costs`)).json()).costs.find((c) => c.kind === 'pay');
  expect(paid.on).toBe('2026-03-02');
  await expect(page.locator('#costs .ck-it:has(.ck-ic.pay)')).toContainText('2');
  // Editing it again without touching the date keeps it.
  await page.locator('#costs .ck-it:has(.ck-ic.pay)').click();
  await expect(dlg.locator('#cf_on')).toHaveValue('2026-03-02');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toBeHidden();
  expect((await (await page.request.get(`/api/polls/${id}/costs`)).json()).costs.find((c) => c.kind === 'pay').on).toBe('2026-03-02');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('the Costs tab fits a phone in German', async ({ browser, baseURL }) => {
  const { ctx, page, errors } = await setup(browser, baseURL, { lang: 'de', phone: true });
  await openTab(page, 'costs');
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
  // The payment sheet (From, To, When) fits too.
  await page.locator('#costs .ck-row').first().locator('[data-ck="pay"]').click();
  await page.locator('#costs .ck-it:has(.ck-ic.pay)').click();
  await expect(dlg.locator('#cf_on')).toBeVisible();
  const spill = await dlg.evaluate((d) => [...d.querySelectorAll('*')].filter((e) => {
    const r = e.getBoundingClientRect(), b = d.getBoundingClientRect(); return r.width && (r.right > b.right + 0.5 || r.left < b.left - 0.5); }).map((e) => e.id || e.className));
  expect(spill).toEqual([]);
  if (SHOTS) { await page.waitForTimeout(600); await page.screenshot({ path: `${SHOTS}/pay-de-phone.png` }); }
  expect(errors).toEqual([]);
  await ctx.close();
});

// Shared kitty: everyone puts 30 in, Olga pays a 60 dinner from the kitty first, 30 is left and shared back out.
for (const v of [{ lang: 'en' }, { lang: 'de', phone: true }, { lang: 'de', phone: true, dark: true }]) {
  test(`kitty: put in, pay from it, share out what's left (${v.lang}${v.phone ? ' phone' : ''}${v.dark ? ' dark' : ''})`, async ({ browser, baseURL }) => {
    const de = v.lang === 'de', tag = `${v.lang}${v.phone ? '-phone' : ''}${v.dark ? '-dark' : ''}`;
    const { ctx, page, errors } = await setup(browser, baseURL, v);
    await openTab(page, 'costs');
    await page.locator('#costs [data-ck="add"]').click();
    const dlg = page.locator('#ckdlg');
    await dlg.locator('[data-cf="kind"][data-v="in"]').click();
    await expect(dlg.locator('.ck-p.on')).toHaveCount(3);
    await dlg.locator('#cf_amt').fill('30');
    await expect(dlg.locator('#cf_tot')).toContainText(de ? '90,00 €' : '€90.00');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/kitty-sheet-${tag}.png` });
    await dlg.getByRole('button', { name: de ? 'Speichern' : 'Save' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.locator('#costs .ck-kt')).toBeVisible();
    await expect(page.locator('#costs .ck-kp .ck-chip')).toHaveCount(3);

    // A dinner Olga paid, left as the sheet opens: "From the kitty first" is on, so the kitty pays her back.
    await page.locator('#costs [data-ck="add"]').click();
    await dlg.locator('#cf_amt').fill('60');
    await dlg.locator('#cf_t').fill(de ? 'Abendessen' : 'Dinner');
    await expect(dlg.locator('#cf_k')).toBeChecked();
    await expect(dlg.locator('#cf_kt')).toHaveText(de ? '60,00 € kommen aus der Kasse zurück' : '€60.00 is paid back from the kitty');
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/kitty-cost-${tag}.png` });
    await dlg.getByRole('button', { name: de ? 'Speichern' : 'Save' }).click();
    await expect(dlg).toBeHidden();
    await expect(page.locator('#costs .ck-kh .ck-r b')).toHaveText(de ? '30,00 €' : '€30.00');
    const kRows = page.locator('#costs .ck-kt .ck-row');
    await expect(kRows).toHaveCount(3);
    await expect(page.locator('#costs .ck-ks')).toHaveText(de ? 'Rest verteilen' : 'Share out what’s left');
    if (v.phone) {
      const over = await page.evaluate(() => [...document.querySelectorAll('#costs *')].filter((e) => {
        const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 0.5 || r.left < -0.5); }).map((e) => e.className));
      expect(over).toEqual([]);
    }
    await expect(page.locator('#costs .ck-it').first()).toContainText(de ? '60,00 € aus der Kasse' : '€60.00 from the kitty');
    if (SHOTS) await page.locator('#pane-costs').screenshot({ path: `${SHOTS}/kitty-tab-${tag}.png` });
    // Share it out: the kitty is empty and everyone is even.
    for (let i = 0; i < 3; i++) { await kRows.first().locator('[data-ck="pay"]').click(); await expect(kRows).toHaveCount(2 - i); }
    await expect(page.locator('#costs .ck-kh .ck-r b')).toHaveText(de ? '0,00 €' : '€0.00');
    await expect(page.locator('#costs .ck-even')).toHaveText(de ? 'Alle sind quitt.' : 'Everyone is even.');
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
