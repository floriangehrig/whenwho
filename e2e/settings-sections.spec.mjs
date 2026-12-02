// Settings → Rounds, Answering and Meetings as row lists (docs/design.md): rules fold out one at a time, rounds have a ⋯ menu.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const [lang, width] of [['en', 375], ['de', 360]]) {
  test(`settings sections: rounds, rules, meeting defaults (${lang})`, async ({ browser, baseURL }) => {
    const headers = { origin: baseURL };
    const owner = await browser.newContext({ viewport: { width, height: 800 }, hasTouch: true });
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner);
    await owner.addInitScript((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    const made = await owner.request.post('/api/polls', { headers, data: { title: 'E2E rounds', kind: 'series', unit: 'week', every: 1, firstStart: day(1), openDays: 2, answerMode: 'both', hourStart: 8, hourEnd: 24 } });
    expect(made.status(), await made.text()).toBe(201);
    const id = (await made.json()).id;
    const get = async () => (await owner.request.get(`/api/polls/${id}`)).json();
    const page = await owner.newPage(), errs = watchErrors(page);
    page.on('dialog', (d) => d.accept());
    const sec = (k) => page.locator(`[data-sset="${k}"]`);
    const open = async (k) => { if (!await sec(k).evaluate((d) => d.open)) await sec(k).locator('summary').first().click(); };
    const noSpill = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      const out = await page.locator('#sf').evaluate((f) => { const r = f.getBoundingClientRect(); // closed tips (bubbles) are not laid out on screen
        return [...f.querySelectorAll('.mqt *, .mrows *, .mqt-hd > *')].filter((x) => x.offsetParent && !x.closest('.tip') && !x.closest('.ddp') && x.getBoundingClientRect().right > r.right + 1).map((x) => x.className); });
      expect(out).toEqual([]);
    };
    const save = async () => { await page.locator('#sf .setbar .btn.primary').click(); await expect(page.locator('.toast').last()).toContainText(/Settings saved|Einstellungen gespeichert/); };

    await page.goto(`/?p=${id}&tab=settings`);
    await page.locator('.atabs [data-atab="settings"]').click();

    // Rounds: open the next one, edit a round in its row, close and reopen it from the ⋯ menu.
    await open('rounds');
    await noSpill();
    await page.locator('[data-nextinst]').click();
    await expect(sec('rounds').locator('[data-round]')).toHaveCount(2);
    const iid = (await get()).instances[0].id, rnd = page.locator(`[data-round="${iid}"]`);
    await rnd.locator('button.mqt-h').click();
    await page.locator('#ie_n').fill('Bring cake');
    await noSpill();
    await page.locator('[data-isave]').click();
    await expect(page.locator('#ieditForm')).toHaveCount(0);
    const menu = async (sel) => { await rnd.locator('.qmore > summary').click();
      const b = await rnd.locator('.ddp').boundingBox();
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(width);
      await rnd.locator(`.ddp ${sel}`).click(); };
    await menu('[data-to="closed"]');
    await expect(rnd.locator('.tag.x')).toBeVisible();
    await menu('[data-to="open"]');
    await expect(rnd.locator('.tag.y')).toBeVisible();

    // Answering: rules start folded; add, edit (the title follows, the field keeps the focus), switch off, remove.
    await open('answering');
    const rows = sec('answering').locator('[data-pati]');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute('aria-expanded', 'false');
    await sec('answering').locator('[data-patadd]').click();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'true');
    await sec('answering').locator('[data-patwd][data-i="4"]').click();
    await expect(rows.nth(1)).toContainText(lang === 'de' ? 'Freitags' : 'Fridays');
    await sec('answering').locator('[data-patdom][data-i="0"]').fill('3');
    await expect(sec('answering').locator('[data-patdom][data-i="0"]')).toBeFocused();
    await noSpill();
    await rows.nth(0).click();
    await expect(rows.nth(1)).toHaveAttribute('aria-expanded', 'false');
    await expect(rows.nth(0)).toBeFocused();
    await sec('answering').locator('[data-patrl="off"]').click();
    await save();
    expect((await get()).poll.dayPattern).toMatchObject({ wd: [4], dom: [3, 31], paused: [{}] });
    await open('answering');
    await rows.nth(1).click();
    await sec('answering').locator('[data-patrl="del"]').click();
    await expect(rows).toHaveCount(1);

    // Meetings: both switches, place and description are saved and shown again.
    await open('meetdef');
    await sec('meetdef').locator('.sw:has(#s_mauto)').click();
    await sec('meetdef').locator('.sw:has(#s_mapply)').click();
    expect(await sec('meetdef').locator('.mrows').first().evaluate((m) => getComputedStyle(m).overflow)).toBe('visible'); // ⓘ bubbles aren't cut off
    await page.locator('#s_mloc').fill('Back room');
    await page.locator('#s_mnote').fill('Bring the agenda');
    await noSpill();
    await save();
    expect((await get()).poll).toMatchObject({ autoMeetings: true, meetApply: true, meetLocation: 'Back room', meetNote: 'Bring the agenda' });
    await page.reload();
    await page.locator('.atabs [data-atab="settings"]').click();
    await open('meetdef');
    await expect(page.locator('#s_mloc')).toHaveValue('Back room');
    await expect(page.locator('#s_mauto')).toBeChecked();
    expect(errs).toEqual([]);
  });
}
