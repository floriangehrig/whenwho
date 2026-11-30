// Plan new → Month: the Results calendar in the planner (docs/features/meetings.md, Plan new views).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

// From the 2nd of next month into the month after, so the month pager shows too.
const now = new Date(), ym = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString().slice(0, 8);
const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 2, 5)).toISOString().slice(0, 10);
const day = (n) => ym + String(n).padStart(2, '0');

for (const [lang, width] of [['en', 1100], ['de', 360], ['de', 700], ['de', 880]]) {
  test(`plan new: month view (${lang}, ${width}px)`, async ({ browser, baseURL }) => {
    const headers = { origin: baseURL }, phone = width < 560;
    const ctx = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: phone });
    await signIn(ctx, baseURL, 'Olga');
    const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E month', kind: 'single', startDate: day(2), endDate: end, answerMode: 'slots', hourStart: 17, hourEnd: 22 } })).json();
    const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
    const entries = { [day(4)]: 'y', [day(5)]: 'y', [day(6)]: 'm' };
    const put = await ctx.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers, data: { name: 'Olga', entries } });
    expect(put.ok(), await put.text()).toBe(true);
    await quiet(ctx);
    await ctx.addInitScript(([l, i]) => { localStorage.setItem('lang', JSON.stringify(l)); localStorage.setItem(`msub:${i}`, '"plan"'); }, [lang, id]);
    const page = await ctx.newPage(), errs = watchErrors(page);
    await page.goto(`/?p=${id}&tab=meetings`);

    // The view row fits and Month is remembered.
    await page.locator('[data-pview="month"]').click();
    await expect(page.locator('#pcal .day').first()).toBeVisible();
    await expect(page.locator('#pgrid')).toHaveCount(0);
    await page.reload();
    const cell = (n) => page.locator(`#pcal [data-pday="${day(n)}"]`);
    await expect(cell(4)).toBeVisible();
    await page.evaluate(() => { const l = document.querySelector('#mplan .wknav .lbl-l'); if (l) l.textContent = 'September 2026'; }); // the longest month name
    const fit = await page.evaluate(() => { const row = document.querySelector('#mplan .vrow').getBoundingClientRect();
      const kids = [...document.querySelectorAll('#mplan .vrow .seg, #mplan .vrow summary, #mplan .vrow .wknav')].map((e) => e.getBoundingClientRect());
      return { page: document.documentElement.scrollWidth, over: Math.max(...kids.map((r) => r.right)) - row.right,
        cut: [...document.querySelectorAll('#mplan .vrow .wknav .lbl')].some((e) => e.scrollWidth > e.clientWidth + 1) }; });
    expect(fit.page).toBeLessThanOrEqual(width);
    expect(fit.over).toBeLessThanOrEqual(1);
    expect(fit.cut).toBe(false); // the month's name isn't cut off

    // A tap opens the day; a drag over the bars picks the hours; Add makes a draft and keeps the month.
    await cell(4).click();
    const panel = page.locator('#mplan .dpanel');
    await expect(panel).toBeVisible();
    await page.locator('#ovbars [data-bh="18"]').scrollIntoViewIfNeeded();
    const a = await page.locator('#ovbars [data-bh="18"]').boundingBox(), b = await page.locator('#ovbars [data-bh="19"]').boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 4 });
    await page.mouse.up();
    expect(await panel.locator('h3').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true); // the day stays readable next to the picked time
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/open-${lang}-${width}.png` });
    await panel.locator('[data-schedule]').click();
    await expect(panel).toHaveCount(0);
    await expect(cell(4)).toHaveClass(/\bdr\b/);
    await expect(page.locator('#drafts [data-dstart]')).toHaveValue('18');
    await expect(page.locator('#drafts [data-dend]')).toHaveValue('20');

    // Without a drag the best hours are added; the panel lists the day's drafts and removes them.
    await cell(5).click();
    await panel.locator('[data-schedule]').click();
    await expect(page.locator('#drafts .dft')).toHaveCount(2);
    await cell(5).click();
    if (process.env.SHOTS) await page.waitForTimeout(3500);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/draft-${lang}-${width}.png` });
    await panel.locator('[data-deldraft]').click();
    await expect(page.locator('#drafts .dft')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    // Dragging across days adds one meeting per day (mouse).
    if (!phone) {
      await cell(10).scrollIntoViewIfNeeded();
      const c = await cell(9).boundingBox(), e = await cell(10).boundingBox();
      await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2);
      await page.mouse.down();
      await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2, { steps: 4 });
      await page.mouse.up();
      await expect(page.locator('#drafts .dft')).toHaveCount(3);
    }
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/end-${lang}-${width}.png`, fullPage: true });

    // Results doesn't inherit the planner's open day, and the hour grid is still there.
    await cell(6).click();
    await page.locator('.atabs [data-atab="answers"]').click();
    await expect(page.locator('#body .dpanel')).toHaveCount(0);
    await page.locator('.atabs [data-atab="meetings"]').click();
    await page.locator('[data-pview="week"]').click();
    await expect(page.locator('#pgrid')).toBeVisible();
    expect(errs).toEqual([]);
  });
}
