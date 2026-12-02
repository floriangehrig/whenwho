// Multi-edit in the Meetings tab (Select): renaming several meetings at once (docs/features/meetings.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;

for (const lang of ['en', 'de']) test(`multi-edit renames the selected meetings (${lang})`, async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  await owner.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E rehearsals', kind: 'single', startDate: day(1), endDate: day(5) } });
  const id = (await made.json()).id;
  const get = async () => (await (await owner.request.get(`/api/polls/${id}`)).json()).instance;
  const titles = async () => Object.fromEntries((await get()).meetings.map((m) => [m.id, m.title]));
  const put = await owner.request.patch(`/api/polls/${id}/instances/${(await get()).id}`, { headers: { origin: baseURL }, data: {
    meetings: [['mtgA', 'First'], ['mtgB', 'Second'], ['mtgC', 'Third']].map(([mid, title], i) => ({ id: mid, date: day(i + 1), start: 19, end: 22, participants: 'all', title, location: 'Hall ' + i })) } });
  expect(put.status()).toBe(200);

  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/?p=${id}&tab=meetings`);
  const title = page.locator('#mb_title'), upd = page.locator('#mb_upd');
  const card = (m) => page.locator(`.meet[data-mtg="${m}"]`);
  // The toolbar buttons keep their look and place in select mode; Compact takes the place of fold / open all.
  const select = page.locator('#mtools > [data-mselect].ib2'), foldAll = page.locator('#mtools > [data-secall]'), compact = page.locator('#mtools > [data-mfold].ib2');
  const box = await select.boundingBox();
  await expect(select).toHaveAttribute('aria-pressed', 'false');
  await select.click();
  await expect(select).toHaveAttribute('aria-pressed', 'true');
  expect(await select.boundingBox()).toEqual(box);
  expect((await compact.boundingBox()).y).toBe(box.y);
  await expect(foldAll).toHaveCount(0);
  await expect(page.locator('#meetings .selecting .card-h .hsc-ic')).toBeVisible();
  await card('mtgA').click();
  await expect(title).toHaveValue('First'); // one selected: its own name
  await card('mtgB').click();
  await expect(title).toHaveValue(''); // different names
  await expect(upd).toBeDisabled();

  // Typing previews on the selected cards only; Update saves just the names.
  await title.fill('Rehearsal with everyone');
  await expect(card('mtgA').locator('.mtitle')).toHaveText('Rehearsal with everyone');
  await expect(card('mtgC').locator('.mtitle')).toHaveText('Third');
  await expect(title).toBeFocused();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/batch-${lang}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await upd.click();
  await expect.poll(titles).toEqual({ mtgA: 'Rehearsal with everyone', mtgB: 'Rehearsal with everyone', mtgC: 'Third' });
  expect((await get()).meetings.map((m) => m.location)).toEqual(['Hall 0', 'Hall 1', 'Hall 2']);

  // Compact view shows the pending name; an emptied title falls back to the poll's title.
  await expect(title).toHaveValue('Rehearsal with everyone');
  await page.locator('[data-mfold]').click();
  await title.fill('');
  await expect(card('mtgA').locator('.mtitle')).toHaveText('E2E rehearsals');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/batch-compact-${lang}.png` });
  await expect(card('mtgC').locator('.mtitle')).toHaveCount(0);
  await upd.click();
  await expect.poll(titles).toEqual({ mtgA: '', mtgB: '', mtgC: 'Third' });
  if (SHOTS) { await page.locator('[data-mfold]').click(); await page.setViewportSize({ width: 1200, height: 800 }); await page.screenshot({ path: `${SHOTS}/batch-wide-${lang}.png` }); }
  await select.click();
  await expect(compact).toHaveCount(0);
  await expect(page.locator('#meetings .selecting')).toHaveCount(0);
  await expect(foldAll).toHaveCount(1); // back (hidden: only one section)
  expect(errs).toEqual([]);
});
