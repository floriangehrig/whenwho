// To-do sections and groups by who (docs/features/todos.md): at phone width the owner adds two sections in the editor; a guest sees
// them as tags, takes an item (it moves under You), folds Nobody yet (kept after a reload) and filters to Mine.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const lang of ['en', 'de']) {
  test(`to-do sections: add, fold, filter at 375px (${lang})`, async ({ browser, baseURL }) => {
    const T = lang === 'de'
      ? { list: 'Leere Liste', you: 'Du', nobody: 'Noch niemand' }
      : { list: 'Empty list', you: 'You', nobody: 'Nobody yet' };
    const setLang = (ctx) => ctx.addInitScript((l) => { try { localStorage.setItem('lang', JSON.stringify(l)); } catch { /* blocked */ } }, lang);
    const vp = { viewport: { width: 375, height: 812 } };

    const owner = await browser.newContext(vp);
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner); await setLang(owner);
    const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E sections bbq', kind: 'single', startDate: day(1), endDate: day(5) } });
    const id = (await made.json()).id;
    const op = await owner.newPage();
    const oerr = watchErrors(op);
    await op.goto(`/?p=${id}&tab=lists`); // lists start on the Lists tab
    await op.locator('#pane-lists .qaskdd > summary').click();
    await op.locator('#pane-lists .qaskdd').getByRole('button', { name: T.list }).click();
    await op.locator('#qe_label').fill('Who brings what?');
    // First row is an item; then a Food section with two items, a Drinks section with one.
    const f = op.locator('#qeForm');
    await f.locator('[data-qeo]').first().fill('Speaker');
    await f.locator('[data-qeoadd="sec"]').click();
    await f.locator('[data-qesec]').first().fill('Food');
    await f.locator('[data-qeoadd=""]').click();
    await f.locator('[data-qeo]').nth(1).fill('Burgers');
    await f.locator('[data-qeoadd=""]').click();
    await f.locator('[data-qeo]').nth(2).fill('Salad');
    await f.locator('[data-qeoadd="sec"]').click();
    await f.locator('[data-qesec]').nth(1).fill('Drinks');
    await f.locator('[data-qeoadd=""]').click();
    await f.locator('[data-qeo]').nth(3).fill('Beer');
    expect(await noSideways(op)).toBe(true);
    await f.locator('.primary').click();
    // Nobody has anything yet: no group headers, the sections show as tags.
    await expect(op.locator('.tk-sh')).toHaveCount(0);
    await expect(op.locator('.qopt.tk', { hasText: 'Burgers' }).locator('.tk-tag')).toHaveText('Food');
    // Reopening the editor shows the header rows again.
    const card = op.locator('.ls-card', { hasText: 'Who brings what?' });
    await card.locator('.qmore > summary').click(); // Edit sits in the ⋯ menu
    await card.locator('.qmore [data-qedit]').click();
    await expect(op.locator('#qeForm [data-qesec]')).toHaveCount(2);
    await expect(op.locator('#qeForm [data-qesec]').first()).toHaveValue('Food');
    await op.locator('#qeForm [data-qecancel]').click();

    const guest = await browser.newContext(vp);
    await quiet(guest); await setLang(guest);
    const gp = await guest.newPage();
    const gerr = watchErrors(gp);
    await gp.goto(`/?p=${id}&tab=questions`);
    await gp.locator('#fq_name').fill('Gus');
    const sh = (l) => gp.locator('.tk-sh', { hasText: l });
    const burgers = gp.locator('.qopt.tk', { hasText: 'Burgers' });
    await expect(burgers.locator('.tk-tag')).toHaveText('Food');
    await burgers.locator('[data-qtask="claim"]').click();
    await expect(burgers).toHaveClass(/\bon\b/);
    // Grouped by who: You (Burgers), then Nobody yet (the other three).
    await expect(gp.locator('.tk-sh')).toHaveCount(2);
    await expect(gp.locator('.tk-sh').first()).toContainText(T.you);
    await expect(sh(T.nobody)).toContainText('3');
    expect(await noSideways(gp)).toBe(true);

    // Fold Nobody yet: Beer goes away, and stays folded after a reload.
    await sh(T.nobody).click();
    await expect(sh(T.nobody)).toHaveAttribute('aria-expanded', 'false');
    await expect(gp.locator('.qopt.tk', { hasText: 'Beer' })).toHaveCount(0);
    await gp.reload();
    await expect(sh(T.nobody)).toHaveAttribute('aria-expanded', 'false');
    await expect(gp.locator('.qopt.tk', { hasText: 'Beer' })).toHaveCount(0);
    await sh(T.nobody).click();

    // Mine: only Burgers is left, under You.
    await gp.locator('.tk-flt [data-tkf="mine"]').click();
    await expect(gp.locator('.qopt.tk')).toHaveCount(1);
    await expect(gp.locator('.qopt.tk')).toContainText('Burgers');
    await expect(gp.locator('.tk-sh')).toHaveCount(1);
    await gp.locator('.tk-flt [data-tkf="open"]').click();
    await expect(gp.locator('.qopt.tk', { hasText: 'Salad' })).toBeVisible();
    await expect(gp.locator('.qopt.tk', { hasText: 'Burgers' })).toHaveCount(0);
    expect(await noSideways(gp)).toBe(true);

    expect(oerr).toEqual([]);
    expect(gerr).toEqual([]);
  });
}
