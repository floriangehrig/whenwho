// Docs tab: cards with title + preview, the full-screen document you type into, saved as Markdown (docs/features/notes.md).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { formTabOn, quiet, signIn, watchErrors } from './helpers.mjs';

async function newPoll(browser, baseURL) {
  const ctx = await browser.newContext();
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?new');
  await page.locator('#title').fill('E2E docs');
  await formTabOn(page, 'docs'); // Docs starts off in a new poll (docs/features/poll-tabs.md)
  await page.locator('#createBtn').click();
  await expect(page).toHaveURL(/[?&]p=[A-Za-z0-9]+/);
  const id = new URL(page.url()).searchParams.get('p');
  await page.goto(`/?p=${id}`);
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Docs' }).click();
  const api = `/api/polls/${id}/notes`;
  const notes = async () => (await (await page.request.get(api)).json()).notes;
  const add = async (title, body) => (await (await page.request.post(api, { headers: { origin: baseURL }, data: { title, body } })).json()).note;
  return { ctx, page, errors, id, api, notes, add };
}

test('owner writes a document, a guest reads it', async ({ browser, baseURL }) => {
  const { ctx, page, errors, id, api, notes } = await newPoll(browser, baseURL);
  await expect(page.getByText('No notes yet.', { exact: false }).first()).toBeVisible();
  const kb = page.keyboard, ed = page.locator('#dx_ed'), dlg = page.locator('#docdlg');

  // New note → Blank: opens full screen with its own address, title selected.
  await page.getByRole('button', { name: 'New note' }).click();
  await page.locator('#dxtpl').getByRole('button', { name: /Blank/ }).click();
  await expect(page.locator('#dx_ti')).toBeFocused();
  await expect(page).toHaveURL(/[?&]doc=/);
  await expect(page.locator('#dx_file')).toHaveCount(0); // uploads are off
  const box = await dlg.boundingBox(), vp = page.viewportSize();
  expect([box.width, box.height].map(Math.round)).toEqual([vp.width, vp.height]);
  await kb.type('Agenda'); await kb.press('Enter');

  // Typed shortcuts format at once; no Markdown symbols stay in the text.
  await kb.type('# Plan'); await kb.press('Enter');
  await kb.type('- '); await kb.press('ControlOrMeta+b'); await kb.type('Snacks'); await kb.press('ControlOrMeta+b'); await kb.press('Enter');
  await kb.type('Drinks'); await kb.press('Enter'); await kb.press('Tab'); await kb.type('Juice'); await kb.press('Enter');
  await kb.press('Enter'); await kb.press('Enter'); // empty item: out one level, then out of the list
  await kb.type('[] Book room'); await kb.press('Enter'); await kb.type('Invite'); await kb.press('Enter'); await kb.press('Enter');
  await kb.type('Literal *stars* and <script>alert(1)</script>'); await kb.press('Enter');
  await kb.type('Map '); await kb.press('ControlOrMeta+k'); await page.locator('#dx_url').fill('example.com/map'); await kb.press('Enter'); await kb.press('Enter');
  await kb.type('/tab'); await expect(page.locator('#mdslash [data-slash="table"]')).toBeVisible(); await kb.press('Enter');
  await expect(ed.locator('th')).toHaveCount(2);
  await kb.press('Tab'); await kb.press('Tab'); await kb.type('cell');

  await expect(ed.locator('h1')).toHaveText('Plan');
  await expect(ed.locator('li b')).toHaveText('Snacks');
  await expect(ed.locator('li li')).toHaveText('Juice');
  await expect(ed.locator('li.md-task')).toHaveText(['Book room', 'Invite']);
  await expect(ed.locator('script')).toHaveCount(0);
  await expect(ed.locator('textarea')).toHaveCount(0);
  await expect(page.locator('#dx_save')).toHaveText('Saved');
  const want = '# Plan\n\n- **Snacks**\n- Drinks\n  - Juice\n\n- [ ] Book room\n- [ ] Invite\n\nLiteral \\*stars\\* and <script>alert(1)</script>\n\n'
    + 'Map [example.com/map](https://example.com/map)\n\n| Column | Column |\n|---|---|\n| cell |  |';
  await expect.poll(async () => (await notes())[0].body).toBe(want);

  // Reloading the address opens the note again; Back closes it: a card with title + preview only.
  await page.reload();
  await expect(ed.locator('h1')).toHaveText('Plan');
  await expect(ed).toContainText('Literal *stars* and <script>alert(1)</script>');
  await page.goBack();
  await expect(dlg).toBeHidden();
  expect(new URL(page.url()).searchParams.get('doc')).toBe(null);
  const card = page.locator('#docs .doc');
  await expect(card.locator('b')).toHaveText('Agenda');
  await expect(card.locator('.doc-pv')).toHaveText(/^Plan\s+Snacks\s+Drinks\s+Juice\s+Book room/);
  await expect(card).not.toContainText('Olga');
  await expect(card.locator('button, svg, input')).toHaveCount(0);
  await expect(page.locator('#dtabn')).toHaveText('1');

  // Ticking a box saves; undo brings it back. Esc closes.
  await card.click();
  const li = ed.locator('li.md-task').first();
  await dlg.evaluate((d) => Promise.all(d.getAnimations().map((x) => x.finished))); // it slides up: positions are only right once it's there
  const tick = async () => { const b = await li.boundingBox(); await page.mouse.click(b.x - 14, b.y + 12); };
  await tick();
  await expect.poll(async () => (await notes())[0].body).toContain('- [x] Book room');
  await tick();
  await expect.poll(async () => (await notes())[0].body).toContain('- [ ] Book room');
  await ed.locator('h1').click(); await kb.press('End'); await kb.type('X'); await kb.press('ControlOrMeta+z');
  await expect(ed.locator('h1')).toHaveText('Plan');

  // Someone else saves meanwhile: the next autosave asks, Keep mine wins.
  const n = (await notes())[0];
  await page.request.put(`${api}/${n.id}`, { headers: { origin: baseURL }, data: { title: 'Theirs', body: 'Their text', force: true } });
  await ed.locator('h1').click(); await kb.press('End'); await kb.type(' A');
  await expect(page.getByText('changed this note meanwhile')).toBeVisible();
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(page.getByText('changed this note meanwhile')).toHaveCount(0);
  await expect.poll(async () => (await notes())[0].body).toContain('# Plan A');
  expect((await notes())[0].title).toBe('Agenda');
  await kb.press('Escape');
  await expect(dlg).toBeHidden();

  // A guest (no account) sees the card and the note full screen, without toolbar or editable text.
  const guestCtx = await browser.newContext();
  await quiet(guestCtx);
  const guest = await guestCtx.newPage();
  const guestErrors = watchErrors(guest);
  await guest.setViewportSize({ width: 375, height: 800 });
  await guest.goto(`/?p=${id}`);
  await guest.getByRole('navigation', { name: 'Poll sections' }).getByRole('button', { name: 'Docs' }).click();
  await expect(guest.getByRole('button', { name: 'New note' })).toHaveCount(0);
  await guest.locator('#docs .doc').click();
  await expect(guest.locator('#dx_ed h1')).toHaveText('Plan A');
  await expect(guest.locator('#docdlg [contenteditable], #docdlg textarea, #docdlg .dx-bar')).toHaveCount(0);
  expect(await guest.evaluate(() => Math.max(document.documentElement.scrollWidth, document.querySelector('#dx_body').scrollWidth))).toBeLessThanOrEqual(375);
  await guest.locator('[data-dxback]').click();
  await expect(guest.locator('#docdlg')).toBeHidden();

  // German labels. An unknown note says so.
  await guest.evaluate(() => localStorage.setItem('lang', JSON.stringify('de')));
  await guest.goto(`/?p=${id}&doc=nosuchnote12`);
  await expect(guest.locator('#docs h2')).toHaveText('Notizen');
  await expect(guest.locator('#toast')).toHaveText('Diese Notiz gibt es nicht mehr.');

  expect(errors, errors.join('\n')).toEqual([]);
  expect(guestErrors, guestErrors.join('\n')).toEqual([]);
  await ctx.close(); await guestCtx.close();
});

test('toolbar, menus and deleting', async ({ browser, baseURL }) => {
  test.setTimeout(60_000);
  const { ctx, page, errors, notes, add } = await newPoll(browser, baseURL);
  await add('One', 'alpha\n\nbeta'); await add('Two', '');
  await page.reload();
  await expect(page.locator('#docs .doc b')).toHaveText(['One', 'Two']);
  await expect(page.locator('#docs .doc-pv').nth(1)).toHaveText('No text yet.');
  await page.locator('#docs .doc').first().click();
  const ed = page.locator('#dx_ed'), kb = page.keyboard, body = async () => (await notes()).find((n) => n.title === 'One').body;
  const pick = async (name) => { await page.getByRole('button', { name: 'Text style' }).click(); await page.locator('#dx_pop').getByRole('button', { name, exact: true }).click(); };
  await ed.locator('p').first().click();
  for (const [name, md] of [['Heading 1', '# alpha'], ['Heading 2', '## alpha'], ['Heading 3', '### alpha'], ['Heading 4', '#### alpha'], ['Heading 5', '##### alpha'], ['Heading 6', '###### alpha'], ['Quote', '> alpha'], ['Code', '```\nalpha\n```'], ['Text', 'alpha']]) {
    await pick(name);
    await expect.poll(body).toBe(`${md}\n\nbeta`);
  }
  await page.evaluate(() => { const p = document.querySelector('#dx_ed p'); p.focus?.(); getSelection().collapse(p.firstChild, 0); }); await kb.type('##### '); // the Markdown shortcut for a level-5 heading
  await expect(ed.locator('h5')).toHaveText('alpha'); await expect.poll(body).toBe('##### alpha\n\nbeta');
  await pick('Heading 5'); await expect.poll(body).toBe('alpha\n\nbeta');
  for (const [name, md] of [['List', '- alpha'], ['Numbered list', '1. alpha'], ['Checklist', '- [ ] alpha']]) {
    await page.getByRole('button', { name, exact: true }).click();
    await expect.poll(body).toBe(`${md}\n\nbeta`);
  }
  await page.getByRole('button', { name: 'Checklist', exact: true }).click(); // again: back to text
  await expect.poll(body).toBe('alpha\n\nbeta');

  // Both lines selected become one list; Backspace at the start takes a line out again.
  await ed.locator('p').first().click(); await kb.press('ControlOrMeta+a'); await page.getByRole('button', { name: 'List', exact: true }).click();
  await expect.poll(body).toBe('- alpha\n- beta');
  await ed.locator('li').nth(1).click(); await kb.press(process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home'); await kb.press('Backspace');
  await expect.poll(body).toBe('- alpha\n\nbeta');
  await kb.press('Backspace');
  await expect.poll(body).toBe('- alphabeta');

  // Table: insert, add a row and a column, delete it.
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.locator('#dx_pop').getByRole('button', { name: 'Divider' }).click();
  await expect.poll(body).toBe('- alphabeta\n\n---');
  await page.getByRole('button', { name: 'Insert', exact: true }).click();
  await page.locator('#dx_pop').getByRole('button', { name: 'Table' }).click();
  const tbl = async (name) => { await page.getByRole('button', { name: 'Change table' }).click(); await page.locator('#dx_pop').getByRole('button', { name }).click(); };
  await tbl('Add row'); await tbl('Add column');
  await expect(ed.locator('tr')).toHaveCount(3); await expect(ed.locator('tr').first().locator('th')).toHaveCount(3);
  await tbl('Delete table'); await expect(ed.locator('table')).toHaveCount(0);

  // Pasted text becomes formatted blocks, HTML in it stays text.
  await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', '## Pasted\n- a\n- b\n\n<img src=x onerror=alert(1)>'); d.setData('text/html', '<img src=x onerror=alert(1)>');
    document.querySelector('#dx_ed').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); });
  await expect(ed.locator('h2')).toHaveText('Pasted');
  await expect(ed.locator('img')).toHaveCount(0);
  await expect.poll(body).toContain('## Pasted\n\n- a\n- b\n\n<img src=x onerror=alert(1)>');

  // A javascript: link is refused.
  await kb.press('ControlOrMeta+k'); await page.locator('#dx_url').fill('javascript:alert(1)'); await kb.press('Enter');
  await expect(ed.locator('a')).toHaveCount(0);
  await kb.press('Escape');

  // ⋯ menu: move, delete.
  const more = async (name) => { await page.locator('.dx-more summary').click(); await page.locator('#dx_menu').getByRole('button', { name }).click(); };
  await more('Move down');
  await expect.poll(async () => (await notes()).map((n) => n.title)).toEqual(['Two', 'One']);
  page.once('dialog', (d) => d.accept());
  await more('Delete');
  await expect(page.locator('#docdlg')).toBeHidden();
  await expect(page.locator('#docs .doc b')).toHaveText(['Two']);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});

test('editing one block keeps the others as they were', async ({ browser, baseURL }) => {
  const { ctx, page, errors, notes, add } = await newPoll(browser, baseURL);
  const blocks = ['edit me', '+ plus\n+ bullets', '* a\n    * deep\n        1) deeper\n* b', '```js\nconst a = `x`;\n\n# no heading\n```', 'a|b\n:--|--:\n1|2', '> quote\n> - in a quote', '##### small', '***', 'two\nlines *it* __bold__ `c*d*` ~~no~~ 5 * 3 snake_case_name C:\\dir',
    '1. one\n   more\n2. two', 'https://example.com/a_b_c and [x](https://example.com/y)'];
  await add('Raw', blocks.join('\n\n'));
  await page.reload();
  await page.locator('#docs .doc').click();
  const ed = page.locator('#dx_ed');
  await ed.locator('p').first().click(); await page.keyboard.press('End'); await page.keyboard.type('!');
  await expect.poll(async () => (await notes())[0].body).toBe(['edit me!', ...blocks.slice(1)].join('\n\n'));

  // Without the kept source: what is written renders the same as before (the blocks above, odd text, every preset note).
  const odd = ['*a* **b** _c_', 'stars * and_ under_score `tick', '\\*escaped\\* \\[x\\](y)', '- [ ] \n- [x] done', '- - x', '1. a\n2. \\- b', '\\# no heading', '1\\. no list', '\\> no quote', '**bold _both_ bold**', '| a \\| b | c |\n|---|---|\n| `x` | **y** |', '[**bold** link](https://example.com/q)', 'x <b>not html</b> &amp; "quotes"'];
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const src = html.slice(html.indexOf('const QB={'), html.indexOf('\n', html.indexOf('  ]; }', html.indexOf('function builtinPresets()'))));
  const presets = new Function('t', `${src}; return builtinPresets();`)((k, v = {}) => k.replace(/\{(\w+)\}/g, (m, x) => v[x] ?? m)).flatMap((p) => (p.data.notes || []).map((x) => x.body));
  expect(presets.length).toBeGreaterThan(15);
  // The page's own functions, cut out of its script (they are private to it) and run in the page.
  const md = html.slice(html.indexOf('const MD_URL='), html.indexOf('// ---- the list ----'));
  const bad = await page.evaluate(`(() => { const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); ${md}
    return ${JSON.stringify([...blocks, ...odd, ...presets])}.map((text) => { const a = document.createElement('div'); a.innerHTML = mdRender(text); const out = mdFromDom(a); return { text, out, was: mdRender(text), now: mdRender(out) }; }).filter((x) => x.was !== x.now); })()`);
  expect(bad).toEqual([]);
  expect(errors, errors.join('\n')).toEqual([]);
  await ctx.close();
});
