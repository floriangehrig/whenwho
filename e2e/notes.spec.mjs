// Docs tab: an owner writes a Markdown note, a guest reads it (docs/features/notes.md).
import { expect, test } from '@playwright/test';
import { quiet, signIn, watchErrors } from './helpers.mjs';

test('owner writes a note in Markdown, a guest reads it', async ({ browser, baseURL }) => {
  const ownerCtx = await browser.newContext();
  await signIn(ownerCtx, baseURL, 'Olga');
  await quiet(ownerCtx);
  const page = await ownerCtx.newPage();
  const errors = watchErrors(page);

  await page.goto('/?new');
  await page.locator('#title').fill('E2E docs');
  await page.locator('#createBtn').click();
  await expect(page).toHaveURL(/[?&]p=[A-Za-z0-9]+/);
  const pollId = new URL(page.url()).searchParams.get('p');
  await page.goto(`/?p=${pollId}`);

  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Docs' }).click();
  await expect(page.getByText('No notes yet.', { exact: false }).first()).toBeVisible();

  // New note: the title is selected, then write block by block in the live editor.
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(page.locator('.doc-ti')).toBeFocused();
  await expect(page.locator('.doc-file')).toHaveCount(0); // uploads are off
  await page.keyboard.type('Agenda');
  await page.locator('[data-mdbadd]').click();
  const kb = page.keyboard;
  await kb.type('# Plan'); await kb.press('Enter');
  await kb.type('- **Snacks**'); await kb.press('Enter'); // the list goes on with "- "
  await kb.type('[ ] Book room'); await kb.press('Enter'); await kb.press('Enter'); // an empty item ends the list
  await kb.type('Map: [here](https://example.com/map)'); await kb.press('Enter');
  await kb.type('<script>alert(1)</script>'); await kb.press('Enter');
  await kb.type('/tab');
  await expect(page.locator('#mdslash [data-slash="table"]')).toBeVisible();
  await kb.press('Enter');
  await kb.press('Escape');

  const note = page.locator('#docs .mdlive');
  await expect(note.locator('h3')).toHaveText('Plan');
  await expect(note.locator('li b')).toHaveText('Snacks');
  await expect(note.locator('input[type=checkbox]')).toHaveCount(1);
  await expect(note.getByRole('link', { name: 'here' })).toHaveAttribute('href', 'https://example.com/map');
  await expect(note.locator('script')).toHaveCount(0);
  await expect(note).toContainText('<script>alert(1)</script>');
  await expect(note.locator('th')).toHaveText(['Column', 'Column']);
  await expect(page.locator('[data-dsave]')).toHaveText('Saved');
  await expect(page.locator('#dtabn')).toHaveText('1');

  // Saved by itself: after a reload the note is still there; clicking a block shows its Markdown.
  await page.reload();
  await expect(note.locator('h3')).toHaveText('Plan');
  await note.locator('.mdb', { hasText: 'Plan' }).click();
  await expect(note.locator('textarea.mdb-src')).toHaveValue('# Plan');
  await kb.press('Escape');
  await expect(note.locator('textarea')).toHaveCount(0);

  // Ticking a checklist box saves it.
  const notesUrl = `/api/polls/${pollId}/notes`;
  const body = async () => (await (await page.request.get(notesUrl)).json()).notes[0];
  await note.locator('input[data-ti]').click();
  await expect.poll(async () => (await body()).body).toContain('- [x] Book room');

  // Someone else saves meanwhile: the next autosave asks, Keep mine wins.
  const n = await body();
  await page.request.put(`${notesUrl}/${n.id}`, { headers: { origin: baseURL }, data: { title: 'Theirs', body: 'Their text', force: true } });
  await note.locator('.mdb', { hasText: 'Plan' }).click();
  await kb.press('End'); await kb.type(' A');
  await expect(page.getByText('changed this note meanwhile')).toBeVisible();
  await page.getByRole('button', { name: 'Keep mine' }).click();
  await expect(page.getByText('changed this note meanwhile')).toHaveCount(0);
  await expect.poll(async () => (await body()).body).toContain('# Plan A');
  expect((await body()).title).toBe('Agenda');

  // A guest (no account) sees the tab and the rendered note, without edit buttons.
  const guestCtx = await browser.newContext();
  await quiet(guestCtx);
  const guest = await guestCtx.newPage();
  const guestErrors = watchErrors(guest);
  await guest.goto(`/?p=${pollId}`);
  await guest.getByRole('navigation', { name: 'Poll sections' }).getByRole('button', { name: 'Docs' }).click();
  await expect(guest.locator('#docs .md h3')).toHaveText('Plan A');
  await expect(guest.getByRole('button', { name: 'New note' })).toHaveCount(0);
  await expect(guest.locator('#docs .mdlive, #docs textarea, #docs .doc-tbar')).toHaveCount(0);

  // Phone width: no horizontal scrolling.
  await guest.setViewportSize({ width: 375, height: 800 });
  expect(await guest.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  // German labels.
  await guest.evaluate(() => localStorage.setItem('lang', JSON.stringify('de')));
  await guest.reload();
  await guest.getByRole('navigation').getByRole('button', { name: 'Dokumente' }).click();
  await expect(guest.locator('#docs h2')).toHaveText('Dokumente');

  expect(errors, errors.join('\n')).toEqual([]);
  expect(guestErrors, guestErrors.join('\n')).toEqual([]);
  await ownerCtx.close(); await guestCtx.close();
});
