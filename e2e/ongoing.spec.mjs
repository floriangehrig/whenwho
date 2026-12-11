// Ongoing polls (docs/features/ongoing-polls.md): past days greyed, "Still all right?" with Confirm,
// half counts in Results, the ⋯ menu (discard since last save), reminder rules in Settings, converting a series.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';
import { MAIL_PORT } from './serve-ports.mjs';

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const day = (n) => iso(new Date(Date.now() + n * 86400000));
const german = (c) => c.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });

test('ongoing: grey past, confirm older answers, half counts, discard, reminder rule', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx); await german(ctx);
  const c = await ctx.request.post('/api/polls', { headers, data: { title: 'E2E ongoing', kind: 'ongoing', horizonDays: 28 } });
  expect(c.status(), await c.text()).toBe(201);
  const { id } = await c.json();
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}`);

  // Past days of this week are greyed and can't be tapped; today and later can.
  const monday = iso(new Date(Date.now() - ((new Date().getDay() + 6) % 7) * 86400000));
  if (monday < day(0)) {
    await expect(page.locator(`.cal [data-day="${monday}"]`)).toHaveClass(/past/);
    await page.locator(`.cal [data-day="${monday}"]`).dispatchEvent('click');
  }
  await page.locator(`.cal [data-day="${day(1)}"]`).click();
  await page.locator('#saveBtn').click();
  await expect(page.locator(`.cal [data-day="${day(1)}"]`)).toHaveClass(/\by\b/);
  if (monday < day(0)) await expect(page.locator(`.cal [data-day="${monday}"]`)).not.toHaveClass(/\by\b/);

  // ⋯ → Discard changes since last save.
  await page.locator(`.cal [data-day="${day(2)}"]`).click();
  await page.locator('.ongdd > summary').click();
  await page.locator('[data-ong="discard"]').click();
  await expect(page.locator(`.cal [data-day="${day(2)}"]`)).not.toHaveClass(/\by\b/);

  // Ask everyone: the notice shows, the day gets a dot, Results count it half.
  expect((await ctx.request.post(`/api/polls/${id}/recheck`, { headers })).status()).toBe(200);
  await page.reload();
  await expect(page.locator('.ongn')).toContainText('Noch alles richtig?');
  await expect(page.locator(`.cal [data-day="${day(1)}"]`)).toHaveClass(/stale/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.e2e-results/ongoing-notice-de.png' });
  await page.getByRole('tab', { name: 'Ergebnisse' }).click();
  await expect(page.locator('.bestcard')).toContainText('½ von 1');
  await page.getByRole('tab', { name: 'Meine Antwort' }).click();
  await page.locator('[data-ongconfirm]').click();
  await expect(page.locator('.ongn')).toHaveCount(0);
  await expect(page.locator('.day.stale')).toHaveCount(0);

  // Settings: add the rule "7 days before next month", save, it shows its next date.
  await page.goto(`/?p=${id}&tab=settings`);
  await page.locator('.atabs [data-atab="settings"]').click();
  await page.locator('#ongRules').evaluate((r) => { const d = r.closest('details'); if (d) d.open = true; });
  await page.locator('[data-ongr="add"]').click();
  await page.locator('[data-ongr="done"]').click();
  await page.locator('#sf .setbar .btn.primary').click();
  await expect(page.locator('#ongRules')).toContainText('7 Tage vor nächstem Monat');
  await expect(page.locator('#ongRules')).toContainText('Nächste:');
  const poll = await (await ctx.request.get(`/api/polls/${id}`)).json();
  expect(poll.poll.remindRules).toHaveLength(1);
  expect(errs).toEqual([]);
});

test('ongoing: Settings converts a recurring series', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E club', kind: 'series', unit: 'month', firstStart: day(0).slice(0, 7), openDays: 7 } })).json();
  const page = await ctx.newPage(), errs = watchErrors(page);
  page.on('dialog', (d) => d.accept());
  await page.goto(`/?p=${id}&tab=settings`);
  await page.locator('.atabs [data-atab="settings"]').click();
  await page.locator('#ongConvert').click();
  await expect(page.locator('#ongRules')).toBeAttached();
  const poll = await (await ctx.request.get(`/api/polls/${id}`)).json();
  expect(poll.poll.kind).toBe('ongoing');
  expect(poll.poll.remindRules[0]).toMatchObject({ n: 1, unit: 'week', dir: 'before', ref: 'month' });
  expect(errs).toEqual([]);
});

test('ongoing: Remind picks people per reason and emails them by first name', async ({ browser, baseURL, playwright }) => {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx); await german(ctx);
  const c = await ctx.request.post('/api/polls', { headers, data: { title: 'E2E remind', kind: 'ongoing' } });
  const { id } = await c.json();
  const g = await (await ctx.request.get(`/api/polls/${id}`)).json();
  // Anna (guest) only entered the next few days: her newer weeks are missing.
  const anon = await playwright.request.newContext({ baseURL });
  const anna = `anna-${Date.now()}@example.com`;
  const r = await anon.post(`/api/polls/${id}/instances/${g.instance.id}/responses`, { headers, data: { name: 'Anna Weber', email: anna, entries: { [day(1)]: 'y', [day(2)]: 'y' } } });
  expect(r.status(), await r.text()).toBe(201);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}`);
  await page.locator('[data-remind]').click();
  const d = page.locator('#ordlg');
  await expect(d).toContainText('Neue Zeiten eintragen');
  await expect(d.locator('[data-orsum="fresh"]')).toHaveText('Alle 1');
  await expect(d.locator('[data-ork="check"]')).toBeDisabled(); // nobody entered anything a while ago
  // The people dropdown: None turns Send off, All brings it back.
  await d.locator('[data-orsum="fresh"]').click();
  await d.locator('[data-orall="fresh:0"]').click();
  await expect(d.locator('[data-orsum="fresh"]')).toHaveText('0 von 1');
  await expect(d.locator('#orm_ok')).toBeDisabled();
  await d.locator('[data-orall="fresh:1"]').click();
  await expect(d.locator('#orm_ok')).toHaveText('An 1 senden');
  await expect(d.locator('#orm_reach')).toContainText('Anna Weber per E-Mail');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await page.screenshot({ path: '.e2e-results/ongoing-remind-de.png' });
  await d.locator('#orm_msg').fill('Im Januar wieder öfter!');
  await d.locator('#orm_ok').click();
  await expect(page.locator('.toast').last()).toContainText('An 1 gesendet: 1 per E-Mail');
  const mail = await (await fetch(`http://localhost:${MAIL_PORT}/last?to=${encodeURIComponent(anna)}`)).json();
  expect(mail.subject).toBe('Olga fragt: Wann hast du Zeit?');
  expect(mail.text).toContain('Hallo Anna,');
  expect(mail.text).toContain('„Im Januar wieder öfter!“');
  // Settings → Ask them opens the same dialog with "Check older times" picked.
  await page.locator('.atabs [data-atab="settings"]').click();
  await page.locator('[data-ongask]').evaluate((b) => { const x = b.closest('details'); if (x) x.open = true; });
  await page.locator('[data-ongask]').click();
  await expect(d.locator('[data-ork="fresh"]')).not.toBeChecked();
  expect(errs).toEqual([]);
});
