// Costs tab: share who pays whom as text, and remind someone of what they owe (docs/features/costs.md, "Asking people to pay").
// CK_SHOTS=<dir> also saves screenshots (phone width, German, light and dark) for a visual check.
import { expect, test } from '@playwright/test';
import { MAIL_PORT } from './serve-ports.mjs';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const SHOTS = process.env.CK_SHOTS || '';

async function setup(browser, baseURL, { lang = 'en', phone = false, dark = false } = {}) {
  const ctx = await browser.newContext({ locale: lang === 'de' ? 'de-DE' : 'en-GB', ...(phone ? { viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true } : {}) });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  await ctx.addInitScript(([l, d]) => { try { localStorage.setItem('lang', JSON.stringify(l)); if (d) localStorage.setItem('theme', '"dark"'); } catch { /* blocked */ } }, [lang, dark]);
  // The share sheet, caught: what the page hands it is what the group chat gets.
  await ctx.addInitScript(() => { navigator.share = (d) => { window.__shared = d; return Promise.resolve(); }; });
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const h = { origin: baseURL };
  const made = await (await page.request.post('/api/polls', { headers: h, data: { title: 'Lisbon weekend', kind: 'single', startDate: '2030-06-12', endDate: '2030-06-14' } })).json();
  const poll = await (await page.request.get(`/api/polls/${made.id}`)).json();
  const entries = Object.fromEntries(poll.dates.map((d) => [d, 'y']));
  const url = `/api/polls/${made.id}/instances/${poll.instance.id}/responses`;
  expect((await page.request.post(url, { headers: h, data: { entries } })).ok()).toBe(true);
  const guests = await browser.newContext();
  const benMail = `ben-${made.id}@example.com`.toLowerCase();
  expect((await guests.request.post(baseURL + url, { headers: h, data: { name: 'Ben', email: benMail, entries } })).ok()).toBe(true);
  expect((await guests.request.post(baseURL + url, { headers: h, data: { name: 'Chloe Wintergreen-Fairbanks', entries } })).ok()).toBe(true);
  await guests.close();
  // Olga paid 90 for all three: Ben and Chloe owe her 30 each.
  const list = await (await page.request.get(`/api/polls/${made.id}/costs`)).json(), pid = (n) => list.people.find((x) => x.name.startsWith(n)).id;
  expect((await page.request.post(`/api/polls/${made.id}/costs`, { headers: h, data: { title: 'Dinner', amount: 9000, currency: 'EUR', paidBy: pid('Olga'), mode: 'equal',
    split: ['Olga', 'Ben', 'Chloe'].map((n) => ({ p: pid(n) })) } })).ok()).toBe(true);
  await page.goto(`/?p=${made.id}&tab=costs`);
  return { ctx, page, errors, id: made.id, benMail };
}

test('the organiser copies who pays whom and reminds a guest by email', async ({ browser, baseURL }) => {
  const { ctx, page, errors, id, benMail } = await setup(browser, baseURL);
  const rows = page.locator('#costs .ck-row');
  await expect(rows).toHaveCount(2);
  // Share: the text for the group chat.
  await page.locator('#costs [data-ck="share"]').click();
  const text = await page.evaluate(() => window.__shared && window.__shared.text);
  expect(text).toContain('Settle up for “Lisbon weekend”:');
  expect(text).toContain('• Ben → Olga: €30.00');
  expect(text).toContain(`/?p=${id}&tab=costs`);
  // Remind Ben: he gets an email that opens the Costs tab.
  await rows.filter({ hasText: 'Ben' }).locator('[data-ck="remind"]').click();
  await expect(page.locator('#toast')).toContainText('Reminder sent to Ben');
  const mail = await (await fetch(`http://localhost:${MAIL_PORT}/last?to=${encodeURIComponent(benMail)}`)).json();
  expect(mail.subject).toContain('settle up');
  expect(mail.text).toContain('€30.00 to Olga');
  // Again the same day: told so, nothing sent.
  await rows.filter({ hasText: 'Ben' }).locator('[data-ck="remind"]').click();
  await expect(page.locator('#toast')).toContainText('They were reminded today already');
  // Chloe left no address: the page says so.
  await rows.filter({ hasText: 'Chloe' }).locator('[data-ck="remind"]').click();
  await expect(page.locator('#toast')).toContainText('can’t be reached here');
  expect(errors).toEqual([]);
  await ctx.close();
});

for (const dark of [false, true]) {
  test(`phone, German${dark ? ', dark' : ''}: the buttons fit in each row`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL, { lang: 'de', phone: true, dark });
    const rows = page.locator('#costs .ck-row');
    await expect(rows).toHaveCount(2);
    await expect(page.locator('#costs [data-ck="share"]')).toHaveAttribute('aria-label', /wer wem was zahlt/);
    for (const r of await rows.all()) {
      const box = await r.boundingBox(), btns = r.locator('button');
      await expect(btns).toHaveCount(2); // Erinnern + Bezahlt
      for (const b of await btns.all()) { const bb = await b.boundingBox(); expect(bb.x + bb.width).toBeLessThanOrEqual(box.x + box.width + 0.5); expect(bb.height).toBeLessThan(40); }
      expect(await r.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (SHOTS) await page.locator('#costs').screenshot({ path: `${SHOTS}/remind-de-375${dark ? '-dark' : ''}.png` });
    expect(errors).toEqual([]);
    await ctx.close();
  });
}

for (const [lang, phone] of [['en', false], ['de', true]]) {
  test(`${lang}${phone ? ', phone' : ''}: Olga adds how to pay her, it goes into the shared text`, async ({ browser, baseURL }) => {
    const { ctx, page, errors } = await setup(browser, baseURL, { lang, phone });
    const pm = page.locator('#costs .ck-pm');
    await pm.locator('[data-ck="payedit"]').click();
    await page.locator('#ck_pn').fill('paypal.me/olga');
    await page.locator('#ck_pn').press('Enter');
    await expect(pm.locator('a')).toHaveAttribute('href', 'https://paypal.me/olga');
    await page.locator('#costs [data-ck="share"]').click();
    const text = await page.evaluate(() => window.__shared && window.__shared.text);
    expect(text).toContain(lang === 'de' ? 'So wird bezahlt:\nOlga: paypal.me/olga' : 'How to pay:\nOlga: paypal.me/olga');
    if (phone) {
      const box = await pm.boundingBox();
      for (const b of await pm.locator('button,.tip').all()) { const bb = await b.boundingBox(); expect(bb.x + bb.width).toBeLessThanOrEqual(box.x + box.width + 0.5); }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      // The editor fits too.
      await pm.locator('[data-ck="payedit"]').click();
      for (const b of await pm.locator('button,input').all()) { const bb = await b.boundingBox(); expect(bb.x + bb.width).toBeLessThanOrEqual(box.x + box.width + 0.5); }
      if (SHOTS) await page.locator('#costs').screenshot({ path: `${SHOTS}/pay-de-375-edit.png` });
      await page.locator('#ck_pn').press('Escape');
      if (SHOTS) await page.locator('#costs').screenshot({ path: `${SHOTS}/pay-de-375.png` });
    }
    expect(errors).toEqual([]);
    await ctx.close();
  });
}
