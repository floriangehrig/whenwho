// Meetings tab: Add to your calendar (banner, header icon, sheet), after-meeting questions as rows in the meeting, and the
// "After each meeting" section in the Questions tab (docs/features/meetings.md, docs/features/questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const width of [360, 1100]) test(`meetings: add to your calendar, after-meeting rows (${width}px)`, async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext({ viewport: { width, height: 800 }, locale: 'de-DE' });
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E calendar', kind: 'single', startDate: day(-6), endDate: day(3) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const r = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
    meetings: [{ id: 'mtgA', date: day(-4), start: 19, end: 22, participants: 'all', title: 'Mukke machen' },
      { id: 'mtgB', date: day(-2), start: 19, end: 22, participants: 'all', title: 'Mukke machen' }],
    questions: [{ type: 'radio', label: 'Jammen oder Covern?', options: [{ label: 'Jammen' }, { label: 'Covern' }], link: { to: 'after' } }] } });
  expect(r.status(), await r.text()).toBe(200);

  const page = await owner.newPage(), errs = watchErrors(page);
  await page.addInitScript(() => localStorage.setItem('lang', 'de'));
  const noSpill = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  await page.goto(`/?p=${id}&tab=meetings`);
  await expect(page.locator('#qpdlg')).toBeVisible(); // the after-meeting prompt asks first
  await page.keyboard.press('Escape');
  await expect(page.locator('#qpdlg')).toBeHidden();

  // Banner on top, and the icon in the toolbar; both open the sheet. The Scheduled header keeps its title on one line.
  const bar = page.locator('#calbar');
  await expect(bar).toBeVisible();
  await expect(bar).toContainText('Zum Kalender');
  for (const l of ['.calbar-t b', '.calbar-t small']) expect(await bar.locator(l).evaluate((e) => e.scrollWidth <= e.clientWidth + 1), l).toBe(true);
  await expect(page.locator('#mtools .mcalb')).toBeVisible();
  // The banner doesn't touch the Meetings / Plan new tabs above it.
  const tabs = await page.locator('#pane-meetings .ws-h').boundingBox(), barBox = await bar.boundingBox();
  expect(barBox.y - (tabs.y + tabs.height)).toBeGreaterThanOrEqual(12);
  expect((await page.locator('#ms_sched .hsc-h h2').boundingBox()).height).toBeLessThan(30);
  await noSpill();
  await bar.locator('[data-subopen]').click();
  const dlg = page.locator('#csdlg');
  await expect(dlg).toBeVisible();
  await expect(dlg.locator('[data-cssub]')).toHaveCount(3);
  await expect(dlg.locator('[data-cssub="google"]')).toHaveAttribute('href', /calendar\.google\.com/);
  await expect(dlg.locator('[data-subcopy]')).toBeVisible();
  await expect(dlg.locator('a[href*="download=1"]')).toContainText('Alle 2 Termine');
  const db = await dlg.boundingBox();
  expect(db.x).toBeGreaterThanOrEqual(0); expect(db.x + db.width).toBeLessThanOrEqual(width);
  await dlg.locator('[data-csclose]').click();
  await expect(dlg).toBeHidden();

  // ✕ hides the banner for good; the header icon stays.
  await bar.locator('[data-subx]').click();
  await expect(bar).toBeHidden();
  await page.reload();
  await expect(page.locator('#qpdlg')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#mtools .mcalb')).toBeVisible();
  await expect(page.locator('#calbar')).toHaveCount(0);
  await page.locator('#mtools .mcalb').click();
  await expect(dlg).toBeVisible();
  await dlg.locator('[data-csclose]').click();

  // The ended meeting asks its after-meeting question as a row (no chip); a tap opens it in the Questions tab.
  await page.locator('[data-mtabb="q"][data-m="mtgB"]').click();
  const row = page.locator('[data-mqx="mtgB"] [data-qgo]');
  await expect(row).toContainText('Jammen oder Covern?');
  await expect(row).toContainText('Nach dem Termin');
  await expect(row).toContainText('Antworten');
  const fs = (l) => l.evaluate((e) => getComputedStyle(e).fontSize);
  expect(await fs(row.locator('.mqx-do'))).toBe(await fs(row.locator('.mqx-sub'))); // Answer reads as part of the small line
  await expect(page.locator('#meetings .qchip')).toHaveCount(0);
  await noSpill();
  await row.click();
  await expect(page.locator('#qs_many .hsc-h')).toContainText('Nach jedem Termin');
  await expect(page.locator('#qs_many .hsc-h')).toContainText('Alle Termine');
  expect(errs).toEqual([]);
});
