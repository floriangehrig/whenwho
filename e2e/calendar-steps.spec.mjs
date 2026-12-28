// Calendar tab stepping (docs/features/overview.md, Calendar): an iCal link's feed is downloaded once and kept for 5 minutes,
// To do once, and the ranges before and after the visible one are fetched in the background, so ← / → steps draw at once.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const ymd = (d) => d.toISOString().slice(0, 10).replace(/-/g, '');

test('calendar: stepping weeks reuses the iCal feed and the prefetched next week', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await signIn(ctx, baseURL, 'Cleo');
  await quiet(ctx);
  // An iCal link (never fetched by the Worker here: the page's request for its feed is answered below).
  const add = await ctx.request.post('/api/me/calendars', { headers: { origin: baseURL }, data: { name: 'Team', url: 'https://example.com/team.ics' } });
  expect(add.ok(), await add.text()).toBeTruthy();
  const next = new Date(Date.now() + 7 * 86400000);
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', 'UID:e2e-1', `DTSTART;VALUE=DATE:${ymd(next)}`,
    `DTEND;VALUE=DATE:${ymd(new Date(next.getTime() + 86400000))}`, 'SUMMARY:Team offsite', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const seen = { feed: 0, todo: 0, upcoming: [] };
  await page.route('**/api/me/calendars/*/busy*', (r) => { seen.feed++; r.fulfill({ status: 200, contentType: 'text/calendar; charset=utf-8', body: ics }); });
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (u.pathname === '/api/me/todo') seen.todo++;
    if (u.pathname === '/api/me/upcoming') seen.upcoming.push(u.searchParams.get('from') + '/' + u.searchParams.get('to')); // with the end: on a Monday, Next up starts on the same day as the week
  });
  await page.addInitScript(() => { try { localStorage.setItem('calv', '"week"'); } catch {} });
  await page.goto('/?view=calendar');
  const lab = page.locator('#calvtab .cv-lab');
  await expect(lab).not.toContainText('Loading');
  // The next and previous weeks are fetched in the background.
  await expect.poll(() => seen.upcoming.length).toBeGreaterThanOrEqual(3);
  const before = seen.upcoming.length, todos = seen.todo;

  // → draws the prefetched week (with the feed's event) without asking for it again.
  await page.locator('#calvtab [data-cvgo="1"]').click();
  await expect(page.locator('#calvtab .k-cal', { hasText: 'Team offsite' })).toBeVisible();
  await expect(lab).not.toContainText('Loading');
  // Back and forth a few weeks: the feed was downloaded once, To do not again (the home page's own To do card loads it too).
  for (const n of [1, 1, -1, -1, -1]) {
    await page.locator(`#calvtab [data-cvgo="${n}"]`).click();
    await expect(lab).not.toContainText('Loading');
  }
  expect(seen.feed).toBe(1);
  expect(seen.todo).toBe(todos);
  // Each step onto a new week asked only for the week beyond it, never twice for the same week.
  expect(new Set(seen.upcoming).size).toBe(seen.upcoming.length);
  expect(seen.upcoming.length).toBeGreaterThan(before);

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
