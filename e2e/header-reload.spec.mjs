// The poll's title and icon reload the page (docs/features/page-ux.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const lang of ['en', 'de']) {
  test(`the poll title and icon reload the page (${lang})`, async ({ browser, baseURL }) => {
    test.slow(); // loads the page five times
    const headers = { origin: baseURL }, width = lang === 'de' ? 360 : 375;
    const owner = await browser.newContext();
    await signIn(owner, baseURL, 'Rita');
    const title = 'E2E summer get-together with the whole family';
    const { id } = await (await owner.request.post('/api/polls', { headers, data: { title, kind: 'single', startDate: day(1), endDate: day(5) } })).json();
    const iid = (await (await owner.request.get(`/api/polls/${id}`)).json()).instance.id;
    const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers, data: {
      questions: [{ type: 'radio', label: 'Starter', options: [{ label: 'Soup' }, { label: 'Salad' }], link: { to: 'poll' } }] } });
    expect(put.status(), await put.text()).toBe(200);

    const guest = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
    await quiet(guest);
    await guest.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const page = await guest.newPage(), errs = watchErrors(page);
    await page.goto(`/?p=${id}`);

    const link = page.getByRole('heading', { level: 1 }).getByRole('link', { name: title });
    const icon = page.locator('#hdr .poll-h > a .tile');
    const mark = () => page.evaluate(() => { window.before = true; });
    const reloaded = async () => {
      await page.waitForFunction(() => !window.before && document.querySelector('#hdr h1 a'));
      expect(new URL(page.url()).searchParams.get('p')).toBe(id);
    };
    await expect(link).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await mark(); await link.click(); await reloaded();
    await mark(); await icon.click(); await reloaded();

    // Marks that haven't been sent come back, without a question.
    const asked = [];
    page.on('dialog', (d) => { asked.push(d.type()); return d.dismiss(); });
    await page.locator('#dgrid .day[data-day]').first().click();
    await expect(page.locator('#status')).toHaveClass(/dirty/);
    await mark(); await icon.click(); await reloaded();
    await expect(page.locator('#status')).toHaveClass(/dirty/);
    expect(asked).toEqual([]);

    // Unsent question answers ask first: Cancel stays, OK reloads (one question only).
    const p2 = await guest.newPage(), errs2 = watchErrors(p2), asked2 = [];
    let accept = false;
    p2.on('dialog', (d) => { asked2.push(d.type()); return accept ? d.accept() : d.dismiss(); });
    await p2.goto(`/?p=${id}&tab=questions`);
    await p2.locator('#questions [data-qpick]').first().click();
    await p2.evaluate(() => { window.before = true; });
    const title2 = p2.locator('#hdr h1 a');
    await title2.click();
    expect(asked2).toEqual(['confirm']);
    expect(await p2.evaluate(() => window.before)).toBe(true);
    accept = true;
    await title2.click();
    await p2.waitForFunction(() => !window.before && document.querySelector('#hdr h1 a'));
    expect(asked2).toEqual(['confirm', 'confirm']);
    expect(errs2).toEqual([]);
    expect(errs).toEqual([]);
    await guest.close(); await owner.close();
  });
}
