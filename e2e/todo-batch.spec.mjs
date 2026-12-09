// To-do lists grouped by who, batch edit and paste (docs/features/todos.md, B1–B5): at phone width in German the owner pastes a list,
// selects items and makes them Everyone items, gives two to a guest, moves one to a new section and deletes it.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const german = (ctx) => ctx.addInitScript(() => { try { localStorage.setItem('lang', '"de"'); } catch { /* blocked */ } });
const LIST = { type: 'signup', label: 'Hüttenwochenende', icon: '🏔️', link: { to: 'poll' }, options: [{ label: 'Zelt' }, { label: 'Kocher' }, { label: 'Karte' }] };

test('grouped by who; paste a list; select → Everyone, Give to…, Section, Delete (375px, German)', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width: 375, height: 812 }, hasTouch: true });
  await signIn(owner, baseURL, 'Olga'); await quiet(owner); await german(owner);
  const poll = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E batch', kind: 'single', startDate: day(1), endDate: day(5) } })).json();
  const g = await (await owner.request.get(`/api/polls/${poll.id}`)).json();
  expect((await owner.request.patch(`/api/polls/${poll.id}/instances/${g.instance.id}`, { headers, data: { questions: [LIST] } })).status()).toBe(200);

  // Guest Gus takes Karte, so there is someone to give items to.
  const guest = await browser.newContext({ viewport: { width: 375, height: 812 } });
  await quiet(guest); await german(guest);
  const gp = await guest.newPage();
  await gp.goto(`/?p=${poll.id}&tab=lists`);
  await gp.locator('#fq_name').fill('Gus');
  await gp.locator('.qopt.tk', { hasText: 'Karte' }).locator('[data-qtask="claim"]').click();
  await expect(gp.locator('.qopt.tk', { hasText: 'Karte' })).toHaveClass(/\bon\b/);

  const page = await owner.newPage(), errs = watchErrors(page);
  page.on('dialog', (d) => d.accept(d.type() === 'prompt' ? 'Bad' : undefined));
  await page.goto(`/?p=${poll.id}&tab=lists`);
  // B1 grouped by who: Gus (Karte), then Nobody yet (Zelt, Kocher).
  await expect(page.locator('.tk-sh')).toHaveCount(2);
  await expect(page.locator('.tk-sh').first()).toContainText('Gus');
  await expect(page.locator('.tk-sh').nth(1)).toContainText('Noch niemand');

  // B2 pasting several lines adds one item per line, bullets taken off, nobody has them yet.
  await page.locator('[data-tkaddin]').evaluate((el) => { const dt = new DataTransfer(); dt.setData('text/plain', '- Wasser\n• Snacks\n\n3. Sonnencreme');
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); });
  await expect(page.locator('.qopt.tk')).toHaveCount(6);
  await expect(page.locator('.qopt.tk', { hasText: 'Sonnencreme' }).locator('[data-qtask="claim"]')).toBeVisible();

  // B3 select two items → Everyone: they move under "Bringen alle mit" with a round tick.
  const row = (l) => page.locator('.qopt.tk', { hasText: l });
  await page.locator('[data-tkselon]').click();
  await row('Wasser').click(); await row('Snacks').click();
  await expect(page.locator('.tk-abn')).toHaveText('2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.screenshot({ path: '.e2e-results/todo-batch-select-de.png' });
  await page.locator('[data-tkba="each"]').click();
  await expect(page.locator('.tk-abar')).toHaveCount(0);
  await expect(page.locator('.tk-sh').first()).toContainText('Bringen alle mit');
  await expect(row('Wasser')).toHaveClass(/\beach\b/);

  // B4 Give to…: Zelt and Kocher (a heading selects its items) go to Gus.
  await page.locator('[data-tkselon]').click();
  await page.locator('.tk-sh', { hasText: 'Noch niemand' }).click();
  await expect(page.locator('.tk-abn')).toHaveText('3'); // Zelt, Kocher, Sonnencreme
  await row('Sonnencreme').click();
  await page.locator('[data-tkba="give"]').click();
  await page.locator('#tkpdlg [data-tkp]', { hasText: 'Gus' }).click();
  await page.locator('#tkpdlg [data-tkpok]').click();
  await expect(row('Zelt').locator('.tk-avs')).toHaveAttribute('title', 'Gus');
  await expect(row('Kocher').locator('.tk-avs')).toHaveAttribute('title', 'Gus');
  await expect(page.locator('.tk-sh', { hasText: 'Gus' })).toContainText('0/3');

  // B5 Section → New section… (prompt "Bad"), then Delete.
  await page.locator('[data-tkselon]').click();
  await row('Sonnencreme').click();
  await page.locator('.tk-abd > summary').click();
  await page.locator('.tk-abd [data-tkba="sec"][data-new]').click();
  await expect(row('Sonnencreme').locator('.tk-tag')).toHaveText('Bad');
  await page.locator('[data-tkselon]').click();
  await row('Sonnencreme').click();
  await page.locator('[data-tkba="del"]').click();
  await expect(row('Sonnencreme')).toHaveCount(0);
  await page.screenshot({ path: '.e2e-results/todo-batch-after-de.png', fullPage: true });
  expect(errs).toEqual([]);
  await owner.close(); await guest.close();
});
