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
  await page.getByRole('button', { name: 'New note' }).click();
  await expect(page.locator('#doc_file')).toHaveCount(0); // uploads are off
  await page.locator('#doc_t').fill('Agenda');
  await page.locator('#doc_b').fill('# Plan\n- **Snacks**\n- [ ] Book room\n\nMap: [here](https://example.com/map)\n\n<script>alert(1)</script>');
  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('.doc-pv h3')).toHaveText('Plan');
  await page.locator('#doc_ed').getByRole('button', { name: 'Save' }).click();

  const note = page.locator('#docs .md');
  await expect(note.locator('h3')).toHaveText('Plan');
  await expect(note.locator('li b')).toHaveText('Snacks');
  await expect(note.locator('input[type=checkbox]')).toHaveCount(1);
  await expect(note.getByRole('link', { name: 'here' })).toHaveAttribute('href', 'https://example.com/map');
  await expect(note.locator('script')).toHaveCount(0);
  await expect(note).toContainText('<script>alert(1)</script>');
  await expect(page.locator('#dtabn')).toHaveText('1');

  // A guest (no account) sees the tab and the rendered note, without edit buttons.
  const guestCtx = await browser.newContext();
  await quiet(guestCtx);
  const guest = await guestCtx.newPage();
  const guestErrors = watchErrors(guest);
  await guest.goto(`/?p=${pollId}`);
  await guest.getByRole('navigation', { name: 'Poll sections' }).getByRole('button', { name: 'Docs' }).click();
  await expect(guest.locator('#docs .md h3')).toHaveText('Plan');
  await expect(guest.getByRole('button', { name: 'New note' })).toHaveCount(0);
  await expect(guest.locator('#docs [data-docedit]')).toHaveCount(0);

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
