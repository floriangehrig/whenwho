// Meetings and Questions tabs as folding sections with one-at-a-time rows (docs/features/meetings.md, questions.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const noSpill = async (page, w) => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);

for (const lang of ['en', 'de']) {
  test(`poll sections: meeting rows, question rows, send and next (${lang})`, async ({ browser, baseURL }) => {
    const headers = { origin: baseURL }, width = lang === 'de' ? 360 : 375;
    const owner = await browser.newContext();
    await signIn(owner, baseURL, 'Olga');
    const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E rows', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
    const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
    const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
      meetings: [{ id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner' }, { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' },
        { id: 'mtgP', date: day(5), start: 18, end: 21, participants: 'all', title: 'Barbecue', proposed: true, vote: 'v1' }],
      questions: [{ type: 'radio', label: 'Starter', options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'poll' } }, { type: 'yesno', label: 'Need a lift', link: { to: 'poll' } },
        { type: 'signup', label: 'Who brings what', options: [{ label: 'Grill' }], link: { to: 'poll' } }] } });
    expect(put.status(), await put.text()).toBe(200);

    const guest = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
    await quiet(guest);
    await guest.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const page = await guest.newPage(), errs = watchErrors(page);

    // Meetings: the next one is open, one row at a time; the choice and folded sections stick after a reload.
    await page.goto(`/?p=${id}&tab=meetings`);
    const row = (m) => page.locator(`[data-mcd="${m}"]`);
    await expect(row('mtgA')).toHaveAttribute('aria-expanded', 'true');
    await row('mtgB').click();
    await expect(row('mtgB')).toHaveAttribute('aria-expanded', 'true');
    await expect(row('mtgA')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#meetings .vsec .vtm')).toContainText('18:00–21:00');
    expect(await page.locator('#meetings .vsec .vtm').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true); // not cut off
    await expect(page.locator('#subbar')).toBeHidden(); // In your calendar starts folded
    await page.locator('#ms_sched [data-sectog]').click();
    await expect(row('mtgA')).toBeHidden();
    await noSpill(page, width);
    await page.reload();
    await expect(page.locator('#ms_sched')).toHaveClass(/shut/);
    await page.locator('[data-secall="meetings"]').click(); // folds everything, then opens everything
    await page.locator('[data-secall="meetings"]').click();
    await expect(row('mtgB')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#subbar')).toBeVisible();
    await expect(page.locator('#subbar .mcal > .btn.ib2')).toHaveCount(3);
    await noSpill(page, width);

    // Questions: the first unanswered one is open, its button sends and opens the next one; to-dos have their own section.
    await page.goto(`/?p=${id}&tab=questions`);
    const q = (l) => page.locator('#questions .qrw', { hasText: l }).locator('[data-qopen]');
    await expect(q('Starter')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#questions .tksec')).toContainText('Who brings what');
    await page.locator('#fq_name').fill('Gus');
    await page.locator('#questions [data-qpick]').first().click();
    await expect(q('Starter')).toHaveAttribute('aria-expanded', 'true'); // answering doesn't fold it
    await page.locator('[data-qnext][data-send]').click();
    await expect(q('Need a lift')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#questions .qrw', { hasText: 'Starter' }).locator('.qmine')).toContainText(lang === 'de' ? 'Du: Soup' : 'You: Soup'); // its result stays open
    await expect(page.locator('#qs_poll .pill.need')).toContainText('1');
    const form = (await (await owner.request.get(`/api/polls/${id}`)).json()).form;
    expect(form.rows.map((r) => r.name)).toEqual(['Gus']);
    // Answering the last one doesn't fold its section; the header shows it's done.
    await page.locator('#questions .qrw.open [data-qyn]').first().click();
    await page.locator('[data-qnext][data-send]').click();
    await expect(page.locator('#qs_poll .pill.g')).toBeVisible();
    await expect(page.locator('#qs_poll')).not.toHaveClass(/shut/);
    await noSpill(page, width);
    expect(errs).toEqual([]);
  });
}

test('poll sections: a required question left open keeps the row button from sending', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL };
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E required', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: { questions: [
    { type: 'yesno', label: 'First', link: { to: 'poll' } }, { type: 'yesno', label: 'Must', req: true, link: { to: 'poll' } }] } });
  const guest = await browser.newContext({ viewport: { width: 375, height: 800 } });
  await quiet(guest);
  const page = await guest.newPage(), errs = watchErrors(page);
  await page.goto(`/?p=${id}&tab=questions`);
  await page.locator('#fq_name').fill('Gus');
  await page.locator('#questions [data-qyn]').first().click();
  await expect(page.locator('[data-qnext]')).toHaveText('Next');
  await page.locator('[data-qnext]').click();
  await page.locator('#questions [data-qyn]').first().click();
  await expect(page.locator('[data-qnext]')).toHaveText('Send');
  await page.locator('[data-qnext]').click();
  await expect(page.locator('.toast').last()).toContainText('Answers sent');
  expect(errs).toEqual([]);
});

test('poll sections: Manage answers cuts a long email off instead of wrapping it', async ({ browser, baseURL }) => {
  const headers = { origin: baseURL }, mail = `maximiliane.${'sehr-langer-nachname.'.repeat(2)}mueller@eine-lange-domain.example.com`;
  const owner = await browser.newContext({ hasTouch: true });
  await quiet(owner);
  await owner.addInitScript(() => localStorage.setItem('lang', '"de"'));
  await signIn(owner, baseURL, 'Olga');
  const { id } = await (await owner.request.post('/api/polls', { headers, data: { title: 'E2E answers', kind: 'single', startDate: day(1), endDate: day(9) } })).json();
  const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
  const guest = await browser.newContext();
  const sent = await guest.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers, data: { name: 'Maximiliane', email: mail, entries: { [day(2)]: 'y' } } });
  expect(sent.ok(), await sent.text()).toBe(true);
  const page = await owner.newPage(), errs = watchErrors(page);
  for (const width of [360, 375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/?p=${id}`);
    await page.locator('[data-tab="group"]').first().click();
    const sec = page.locator('details[data-keep="rOpen"]');
    if (!(await sec.evaluate((d) => d.open))) await sec.locator('summary').click();
    const who = sec.locator('.rlist .grow');
    await expect(who).toHaveAttribute('title', `Maximiliane · ${mail}`);
    const tops = await sec.locator('.rlist li').evaluate((li) => [...li.children].map((c) => { const r = c.getBoundingClientRect(); return (r.top + r.bottom) / 2; }));
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(4); // all on one row
    expect(await who.evaluate((e) => e.getClientRects().length === 1 && e.offsetHeight < 30)).toBe(true); // one line of text
    if (width < 400) expect(await who.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true); // cut off
    await noSpill(page, width);
    if (process.env.SHOT) await sec.screenshot({ path: `${process.env.SHOT}/a${width}.png` });
  }
  expect(errs).toEqual([]);
});
