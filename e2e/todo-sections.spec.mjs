// To-do sections (docs/features/todos.md): at phone width the owner adds two sections in the editor, a guest sees the headers
// with "n of m", folds one (kept after a reload) and filters to Mine.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const noSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

for (const lang of ['en', 'de']) {
  test(`to-do sections: add, fold, filter at 375px (${lang})`, async ({ browser, baseURL }) => {
    const T = lang === 'de'
      ? { list: 'Aufgabenliste', mine: 'Meine', open: 'Noch offen', of: (a, b) => `${a} von ${b}` }
      : { list: 'To-do list', mine: 'Mine', open: 'Still open', of: (a, b) => `${a} of ${b}` };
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
    await expect(op.locator('.tk-sh')).toHaveCount(3);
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
    await expect(sh('Food')).toContainText(T.of(0, 2));
    await expect(gp.locator('.tk-sh').last()).toContainText(lang === 'de' ? 'Sonstiges' : 'Other'); // Speaker, without a section, goes last
    const burgers = gp.locator('.qopt.tk', { hasText: 'Burgers' });
    await burgers.locator('[data-qtask="claim"]').click();
    await expect(burgers).toHaveClass(/\bon\b/);
    await expect(sh('Food')).toContainText(T.of(1, 2));
    expect(await noSideways(gp)).toBe(true);

    // Fold Drinks: Beer goes away, and stays folded after a reload.
    await sh('Drinks').click();
    await expect(sh('Drinks')).toHaveAttribute('aria-expanded', 'false');
    await expect(gp.locator('.qopt.tk', { hasText: 'Beer' })).toHaveCount(0);
    await gp.reload();
    await expect(sh('Drinks')).toHaveAttribute('aria-expanded', 'false');
    await expect(gp.locator('.qopt.tk', { hasText: 'Beer' })).toHaveCount(0);

    // Mine: only Burgers is left, under Food.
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
