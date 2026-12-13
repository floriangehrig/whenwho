// ⓘ tips: hidden bubbles take no room (they used to make phones scroll sideways), open ones stay inside the screen (docs/design.md).
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Opens every visible ⓘ: its bubble is inside the screen and the page doesn't scroll sideways. */
async function openTips(page) {
  const w = page.viewportSize().width;
  for (const tip of await page.locator('.tip').all()) {
    if (!await tip.isVisible()) continue;
    await tip.focus();
    const text = await tip.textContent(), bb = await tip.locator('.tipb').boundingBox();
    expect(bb.x, text).toBeGreaterThanOrEqual(0);
    expect(bb.x + bb.width, text).toBeLessThanOrEqual(w);
    expect(await wide(page), text).toBe(0);
  }
  await page.evaluate(() => document.activeElement.blur());
}

for (const lang of ['en', 'de']) test(`info tips never widen the New poll page on a phone (${lang})`, async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  await ctx.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.goto('/?new');
  await page.locator('[data-nset]').first().waitFor();
  // Every section open, for a one-off, a recurring and an ongoing poll.
  for (const kind of ['single', 'series', 'ongoing']) {
    await page.locator(`input[name="kind"][value="${kind}"]`).check({ force: true });
    await page.evaluate(() => document.querySelectorAll('details[data-nset]').forEach((d) => { d.open = true; }));
    const rule = page.locator('#pat_np [aria-expanded="false"]').first(); // the Days / Dates / Time fields of a rule
    if (await rule.isVisible()) await rule.click();
    await page.waitForTimeout(400);
    expect(await wide(page), kind).toBe(0);
    await openTips(page);
  }
  expect(errs).toEqual([]);
});

test('info tips: account, costs and planner fit a phone in German', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const ctx = await browser.newContext({ viewport: { width: 360, height: 800 }, hasTouch: true });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  await ctx.addInitScript(() => localStorage.setItem('lang', '"de"'));
  const { id } = await (await ctx.request.post('/api/polls', { headers, data: { title: 'E2E tips', kind: 'single', startDate: day(1), endDate: day(6) } })).json();
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await ctx.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers, data: { name: 'Olga', entries: { [day(3)]: 'y' } } });
  expect(put.ok(), await put.text()).toBe(true);
  const page = await ctx.newPage(), errs = watchErrors(page);
  await page.goto('/?account');
  await expect(page.locator('#notifications')).toBeVisible();
  await expect(page.locator('.ntg .ntl').first()).toBeVisible();
  expect(await wide(page)).toBe(0);
  await openTips(page);
  await page.goto(`/?p=${id}&tab=costs`);
  await expect(page.locator('#costs .ws-h')).toBeVisible();
  expect(await wide(page)).toBe(0);
  await openTips(page);

  // Plan new with a draft: Questions opens without its old ⓘ.
  await page.goto(`/?p=${id}&tab=meetings`);
  await page.locator('[data-msub="plan"]').first().click();
  // Quick Suggest is as tall as its fields (a class name shared with a chip once squeezed it to 32 px).
  await page.locator('[data-sugopen]:visible').first().click();
  const holds = (l) => l.evaluate((e) => e.scrollHeight <= e.clientHeight + 2 && e.clientHeight > 150);
  await expect.poll(() => holds(page.locator('#sugp'))).toBe(true);
  await openTips(page);
  await page.locator('[data-sugopen]:visible').first().click();
  await page.locator(`#mplan [data-pday="${day(3)}"]`).first().click();
  if (await page.locator('#mplan .dpanel [data-schedule]').count()) await page.locator('#mplan .dpanel [data-schedule]').click();
  await page.locator('#dm_qs > summary').click();
  await expect(page.locator('#dm_mqt')).toBeVisible();
  await openTips(page);
  // The same for Quick fill on the answer page.
  await page.goto(`/?p=${id}`);
  await openTab(page, 'answers');
  await page.locator('[data-tab="mine"]:visible').first().click();
  await page.locator('[data-qf]:visible').first().click();
  await expect.poll(() => holds(page.locator('.qf:not(.sugp)'))).toBe(true);
  expect(await wide(page)).toBe(0);
  expect(errs).toEqual([]);
});
