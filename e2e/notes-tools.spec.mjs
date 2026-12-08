// Docs writing tools: templates, outline + folding, callouts, find, download, history, comments (docs/features/notes.md).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { formTabOn, quiet, signIn, watchErrors } from './helpers.mjs';

async function newPoll(browser, baseURL, viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport });
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?new');
  await page.locator('#title').fill('E2E tools');
  await formTabOn(page, 'docs'); // Docs starts off in a new poll (docs/features/poll-tabs.md)
  await page.locator('#createBtn').click();
  await expect(page).toHaveURL(/[?&]p=[A-Za-z0-9]+/);
  const id = new URL(page.url()).searchParams.get('p');
  await page.goto(`/?p=${id}`);
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Docs' }).click();
  const api = `/api/polls/${id}/notes`;
  const notes = async () => (await (await page.request.get(api)).json()).notes;
  return { ctx, page, errors, id, api, notes };
}

test('templates, outline, callouts, find and download', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ctx, page, errors, notes } = await newPoll(browser, baseURL);
  const ed = page.locator('#dx_ed'), dlg = page.locator('#docdlg'), body = async () => (await notes())[0].body;

  // New note asks for a template; Agenda starts with its headings.
  await page.getByRole('button', { name: 'New note' }).click();
  const tpl = page.locator('#dxtpl');
  await expect(tpl.getByRole('button', { name: /Blank/ })).toBeVisible();
  await tpl.getByRole('button', { name: /^Agenda/ }).click();
  await expect(ed.locator('h2').first()).toHaveText('Goal');
  const md0 = await body();
  expect(md0).toContain('## Topics\n\n1. Welcome · 5 min');

  // Outline: a column on wide screens, with words and tasks; folding hides a section, the Markdown stays.
  const toc = page.locator('#dx_toc');
  await expect(toc.locator('.dx-tg')).toHaveText(['Goal', 'Topics', 'Decisions', 'Next steps']);
  await expect(toc.locator('.dx-toc-st')).toContainText('0 of 1 tasks done');
  await toc.getByRole('button', { name: 'Fold section' }).nth(1).click();
  await expect(ed.locator('ol')).toBeHidden();
  await expect(ed.locator('h2').nth(1)).toBeVisible();
  await toc.getByRole('button', { name: 'Show section' }).click();
  await expect(ed.locator('ol')).toBeVisible();
  expect(await body()).toBe(md0);

  // A Tip box from + saves as > [!TIP] and stays one after reopening.
  await ed.locator('p').first().click();
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.locator('#dx_pop').getByRole('button', { name: 'Tip box' }).click();
  await expect(ed.locator('blockquote[data-call="tip"]')).toHaveCount(1);
  await expect.poll(body).toContain('> [!TIP]\n> What should be decided or done by the end?');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.locator('#dx_pop').getByRole('button', { name: 'Tip box' }).click(); // again: back to text
  await expect(ed.locator('blockquote')).toHaveCount(0);
  await expect.poll(body).toBe(md0);

  // Find: Ctrl/⌘ + F, counts, Esc closes.
  await ed.locator('p').first().click();
  await page.keyboard.press('ControlOrMeta+f');
  await expect(page.locator('#dx_fq')).toBeFocused();
  await page.keyboard.type('min');
  await expect(page.locator('#dx_fn')).toHaveText('1/3');
  await page.keyboard.press('Enter');
  await expect(page.locator('#dx_fn')).toHaveText('2/3');
  await page.keyboard.press('Escape');
  await expect(page.locator('#dx_find')).toBeHidden();
  await expect(dlg).toBeVisible();

  // Download gives the Markdown with the title.
  await dlg.locator('.dx-more summary').click();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download (.md)' }).click()]);
  expect(dl.suggestedFilename()).toBe('Agenda.md');
  expect(readFileSync(await dl.path(), 'utf8')).toBe(`# Agenda\n\n${md0}\n`);

  // Save as template: it shows up under My templates.
  page.once('dialog', (d) => d.accept('Team agenda'));
  await dlg.locator('.dx-more summary').click();
  await page.getByRole('button', { name: 'Save as template' }).click();
  await expect(page.locator('#toast')).toHaveText('Template saved');
  await page.getByRole('button', { name: 'Back' }).first().click();
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(tpl.locator('.tpl-h')).toHaveText('My templates');
  await tpl.getByRole('button', { name: /^Team agenda/ }).click();
  await expect(ed.locator('h2').first()).toHaveText('Goal');
  await expect.poll(async () => (await notes()).length).toBe(2);

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('history and comments', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ctx, page, errors, api, notes } = await newPoll(browser, baseURL);
  const ed = page.locator('#dx_ed'), side = page.locator('#dx_side');
  const n = (await (await page.request.post(api, { headers: { origin: baseURL }, data: { title: 'Plan', body: 'Bring snacks\n\nMeet at noon' } })).json()).note;
  await page.request.put(`${api}/${n.id}`, { headers: { origin: baseURL }, data: { title: 'Plan', body: 'Bring drinks\n\nMeet at noon', base: n.at, snap: true } });
  await page.reload();
  await page.locator('#docs .doc').first().click();

  // History: the older text, compared with now, restored.
  await page.getByRole('button', { name: 'History' }).click();
  await expect(side.locator('.dx-vr')).toHaveCount(2);
  await side.locator('button.dx-vr').click();
  await expect(side.locator('.dx-dl.dx-d')).toHaveText(['−Bring snacks']);
  await expect(side.locator('.dx-dl.dx-a')).toHaveText(['+Bring drinks']);
  page.once('dialog', (d) => d.accept());
  await side.getByRole('button', { name: 'Restore this version' }).click();
  await expect(ed.locator('p').first()).toHaveText('Bring snacks');
  await expect.poll(async () => (await notes())[0].body).toBe('Bring snacks\n\nMeet at noon');

  // Comments: select text → Comment → the passage is highlighted, resolve.
  await ed.locator('p').nth(1).dblclick(); // selects a word
  await page.evaluate(() => { const p = document.querySelectorAll('#dx_ed p')[1], r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await page.locator('#dx_cmb').click();
  await side.locator('.dx-new textarea').fill('Noon is too early');
  await side.getByRole('button', { name: 'Comment', exact: true }).click();
  await expect(side.locator('.dx-th')).toHaveCount(1);
  await expect(side.locator('.dx-th .dx-q')).toHaveText('Meet at noon');
  await expect(page.locator('#dx_cmn')).toHaveText('1');
  expect(await page.evaluate(() => CSS.highlights.get('dx-cmt').size)).toBe(1);
  await side.getByRole('button', { name: 'Resolve' }).click();
  await expect(side.locator('.dx-th')).toHaveCount(0);
  await expect(page.locator('#dx_cmn')).toBeHidden();
  expect(await page.evaluate(() => CSS.highlights.get('dx-cmt').size)).toBe(0);

  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('preview lock: read the note, links open, the choice is kept, new notes open for writing', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ctx, page, errors, notes, api } = await newPoll(browser, baseURL);
  const ed = page.locator('#dx_ed');
  const r0 = await page.request.post(api, { headers: { origin: baseURL }, data: { title: 'Links', body: 'See [the site](https://example.com/x) now.\n\n- [ ] Box' } });
  expect(r0.ok()).toBe(true);
  await page.reload();
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Docs' }).click();
  await page.locator('#docs').getByText('Links').click();
  await expect(ed).toHaveAttribute('contenteditable', 'true');

  // Preview: no editing, no toolbar, the link opens in a new tab.
  await page.locator('[data-dxlock="1"]').click();
  await expect(ed).not.toHaveAttribute('contenteditable', /.*/);
  await expect(page.locator('.dx-bar')).toHaveCount(0);
  await expect(page.locator('#docdlg')).toHaveClass(/\bro\b/);
  const [tab] = await Promise.all([ctx.waitForEvent('page'), ed.getByRole('link', { name: 'the site' }).click()]);
  await expect.poll(() => tab.url()).toContain('example.com/x'); await tab.close();
  expect((await notes())[0].body).toBe('See [the site](https://example.com/x) now.\n\n- [ ] Box');

  // Kept on this device: reopening the note shows the preview again; Edit switches back.
  await page.locator('[data-dxback]').click();
  await page.locator('#docs').getByText('Links').click();
  await expect(page.locator('[data-dxlock="0"]')).toBeVisible();
  await page.locator('[data-dxlock="0"]').click();
  await expect(ed).toHaveAttribute('contenteditable', 'true');
  await page.locator('[data-dxlock="1"]').click();

  // A new note opens for writing even with the preview on.
  await page.locator('[data-dxback]').click();
  await page.getByRole('button', { name: 'New note' }).click();
  await page.locator('#dxtpl').getByRole('button', { name: /Blank/ }).click();
  await expect(page.locator('#dx_ti')).toBeFocused();
  await expect(ed).toHaveAttribute('contenteditable', 'true');
  expect(errors).toEqual([]);
  await ctx.close();
});
