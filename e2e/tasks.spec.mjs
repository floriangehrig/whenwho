// To-dos (docs/features/todos.md): the owner makes a to-do list, a guest takes an item and ticks it done,
// the owner assigns another item to the guest.
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

for (const lang of ['en', 'de']) {
  test(`to-do list: take, tick done, assign (${lang})`, async ({ browser, baseURL }) => {
    const T = lang === 'de'
      ? { list: 'Leere Liste', add: 'Aufgabe', full: 'Voll', part: 'Aufgaben · 1', done: 'Fertig', assign: 'Zuteilen an …' }
      : { list: 'Empty list', add: 'To-do', full: 'Full', part: 'To-dos · 1', done: 'Done', assign: 'Assign to…' };
    const setLang = (ctx) => ctx.addInitScript((l) => { try { localStorage.setItem('lang', JSON.stringify(l)); } catch { /* blocked */ } }, lang);

    // Owner: a poll with a to-do list made in the editor.
    const owner = await browser.newContext();
    await signIn(owner, baseURL, 'Olga');
    await quiet(owner); await setLang(owner);
    const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E barbecue', kind: 'single', startDate: day(1), endDate: day(5) } });
    expect(made.status()).toBe(201);
    const id = (await made.json()).id;
    const op = await owner.newPage();
    const oerr = watchErrors(op);
    await op.goto(`/?p=${id}&tab=lists`); // lists start on the Lists tab
    await op.locator('#pane-lists .qaskdd > summary').click();
    await op.locator('#pane-lists .qaskdd').getByRole('button', { name: T.list }).click();
    await op.locator('#qe_label').fill('Who brings what?');
    await op.locator('#qeForm [data-qeo]').first().fill('Salad');
    await op.locator('#qeForm [data-qeos]').first().selectOption('1');
    await op.locator('#qeForm [data-qeoadd=""]').click();
    await op.locator('#qeForm [data-qeo]').nth(1).fill('Drinks');
    await op.locator('#qeForm .primary').click();
    await expect(op.locator('.qopt.tk', { hasText: 'Drinks' })).toBeVisible();

    // Guest: takes Salad (1 slot), sees it in Your part, ticks it done.
    const guest = await browser.newContext();
    await quiet(guest); await setLang(guest);
    const gp = await guest.newPage();
    const gerr = watchErrors(gp);
    await gp.goto(`/?p=${id}&tab=questions`);
    await gp.locator('#fq_name').fill('Gus');
    const salad = gp.locator('.qopt.tk', { hasText: 'Salad' });
    await salad.locator('[data-qtask="claim"]').click();
    await expect(salad).toHaveClass(/\bon\b/);
    await expect(salad.locator('[data-qtask="drop"]')).toBeVisible();
    await expect(gp.locator('#todo')).toContainText(T.part);
    await salad.locator('.tk-ck').click(); // my item's box ticks it done
    await expect(salad.locator('.tk-ck')).toHaveAttribute('aria-checked', 'true');
    await expect(salad).toHaveClass(/done/);

    // Owner: Salad is full; assigns Drinks to Gus.
    await op.reload();
    await expect(op.locator('.qopt.tk', { hasText: 'Salad' }).locator('.tk-avs')).toHaveAttribute('title', 'Gus');
    await expect(op.locator('.qopt.tk', { hasText: 'Salad' })).toHaveClass(/done/);
    await expect(op.locator('.tk-sh', { hasText: 'Gus' })).toBeVisible(); // grouped by who
    const drinks = op.locator('.qopt.tk', { hasText: 'Drinks' });
    await drinks.locator('[data-tkpick]').click();
    const dlg = op.locator('#tkpdlg');
    await dlg.locator('[data-tkp]', { hasText: 'Gus' }).click();
    await dlg.locator('[data-tkpok]').click();
    await expect(drinks.locator('.tk-avs')).toHaveAttribute('title', 'Gus');
    await expect(drinks.locator('.tk-sub .tk-by')).toBeVisible();

    // Assign while editing: a new item, given to Gus in the editor, is his once the list is saved.
    await op.locator('.ls-card', { hasText: 'Who brings what?' }).locator('.qmore > summary').first().click();
    await op.locator('.ls-card', { hasText: 'Who brings what?' }).locator('.qmore [data-qedit]').first().click();
    await expect(op.locator('#qeForm [data-qeas]').nth(1)).toHaveClass(/has/); // Drinks: Gus already
    await op.locator('#qeForm [data-qeoadd=""]').click();
    await op.locator('#qeForm [data-qeo]').nth(2).fill('Ice');
    await op.locator('#qeForm [data-qeas]').nth(2).click();
    await dlg.locator('[data-tkp]', { hasText: 'Gus' }).click();
    await dlg.locator('[data-tkpok]').click();
    await expect(op.locator('#qeForm [data-qeas]').nth(2)).toHaveClass(/has/);
    await op.locator('#qeForm .primary').click();
    await expect(op.locator('.qopt.tk', { hasText: 'Ice' }).locator('.tk-sub .tk-by')).toBeVisible();

    // Guest: the assigned item is theirs and can't be dropped.
    await gp.reload();
    const gd = gp.locator('.qopt.tk', { hasText: 'Drinks' });
    await expect(gd).toHaveClass(/\bon\b/);
    await expect(gd.locator('.tk-lk')).toBeVisible(); // a lock instead of ×: only the organiser takes it off
    await expect(gd.locator('[data-qtask="drop"]')).toHaveCount(0);

    expect(oerr).toEqual([]);
    expect(gerr).toEqual([]);
    await owner.close(); await guest.close();
  });
}
