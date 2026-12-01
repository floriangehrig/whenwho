// Home tabs (docs/features/home-tabs.md): Inbox · Polls · Calendar under the greeting.
import { expect, test } from '@playwright/test';
import { signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('home tabs: inbox first, own addresses, back button, chats, polls, calendar', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 1200, height: 900 } });
  await signIn(ctx, baseURL, 'Olga');
  const headers = { origin: baseURL };
  // A poll of mine with a reply-by date in two days, and a message in its chat from someone else.
  const made = await ctx.request.post('/api/polls', { headers, data: { title: 'E2E offsite', kind: 'single', startDate: day(1), endDate: day(5), deadline: day(2) } });
  expect(made.status()).toBe(201);
  const pollId = (await made.json()).id;

  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.addInitScript(() => { try { localStorage.setItem('tour', JSON.stringify({ home: 9, new: 9, account: 9, answer: 9, edit: 9, manage: 9 })); } catch {} });
  await page.goto('/');

  // Inbox is the first tab; the owner's reply-by date shows in To do, not in Next up.
  const tabs = page.locator('.htabs');
  await expect(tabs.getByRole('link', { name: /Inbox/ })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#hp_todo')).toContainText('Replies close on your poll');
  await expect(page.locator('#hp_upc')).not.toContainText('Replies close');

  // Polls tab has its own address; Back returns to the Inbox.
  await tabs.getByRole('link', { name: /Polls/ }).click();
  await expect(page).toHaveURL(/\?view=polls/);
  await expect(page.locator('#hp_polls')).toContainText('E2E offsite');
  await page.locator('[data-hpview="list"]').click();
  await expect(page.locator('#hp_polls.list')).toBeVisible();
  // Sort: the newest poll ("Zulu picnic") comes first by default; Title A–Z puts "E2E offsite" first, and stays after a reload.
  expect((await ctx.request.post('/api/polls', { headers, data: { title: 'Zulu picnic', kind: 'single', startDate: day(1), endDate: day(3) } })).status()).toBe(201);
  await page.reload();
  await expect(page.locator('#hp_polls .pc-title').first()).toHaveText('Zulu picnic');
  await page.locator('.hp-tools .hp-dd > summary').click();
  await page.locator('[data-hpsort][data-v="az"]').click();
  await expect(page.locator('#hp_polls .pc-title').first()).toHaveText('E2E offsite');
  await page.reload();
  await expect(page.locator('#hp_polls .pc-title').first()).toHaveText('E2E offsite');
  await page.goBack();
  await expect(tabs.getByRole('link', { name: /Inbox/ })).toHaveAttribute('aria-current', 'page');

  // Calendar tab draws the full calendar inline.
  await page.goto('/?view=calendar');
  await expect(page.locator('#calvtab #cv_bar')).toBeVisible();
  await expect(page.locator('#calvtab [data-cvview="month"]')).toBeVisible();
  await expect(page.locator('#calvtab [data-cvview="list"]')).toBeVisible();

  // Remind on the To do row opens the poll's Remind dialog.
  await page.goto('/');
  await page.locator(`#hp_todo a[href*="remind=1"][href*="${pollId}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(`p=${pollId}`));
  await expect(page.locator('#rmdlg')).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);

  // ---- Chats: an unread message shows, its preview marks it read, a reply goes into the chat.
  await chatsCheck(browser, baseURL, ctx);

  // ---- Phone: no sideways scrolling on any tab (same account, phone-sized context).
  const phone = await browser.newContext({ viewport: { width: 375, height: 800 }, isMobile: true, hasTouch: true, storageState: await ctx.storageState() });
  const pp = await phone.newPage();
  const perr = watchErrors(pp);
  await pp.addInitScript(() => { try { localStorage.setItem('tour', JSON.stringify({ home: 9 })); localStorage.setItem('nudge', JSON.stringify({ off: 1 })); } catch {} });
  for (const v of ['/', '/?view=polls', '/?view=calendar']) {
    await pp.goto(v);
    await expect(pp.locator('.htabs')).toBeVisible();
    const wide = await pp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(wide, `horizontal scroll on ${v}`).toBe(false);
  }
  // Calendar on a phone: the month lists the picked day under it; the filter is a sheet over the calendar.
  await pp.locator('#calvtab [data-cvview="month"]').click();
  await expect(pp.locator('#calvtab .cv-ag')).toBeVisible();
  await pp.locator(`#calvtab .cv-dn[data-cvday="${day(2)}"]`).first().click();
  await expect(pp.locator('#calvtab .cv-mc.sel')).toHaveAttribute('data-cvcell', day(2));
  await expect(pp.locator('#calvtab .cv-ag')).toContainText('E2E offsite');
  await pp.locator('#calvtab .cv-fbtn').click();
  await expect(pp.locator('#cv_side')).toBeVisible();
  await expect(pp.locator('#cv_view')).toBeVisible();
  await pp.locator('#cv_scrim').click({ position: { x: 20, y: 20 } });
  await expect(pp.locator('#cv_side')).toBeHidden();
  expect(perr, perr.join('\n')).toEqual([]);
  await phone.close();
  await ctx.close();
});

async function chatsCheck(browser, baseURL, ownerCtx) {
  const headers = { origin: baseURL };
  const pollId = (await (await ownerCtx.request.post('/api/polls', { headers, data: { title: 'E2E chat poll', kind: 'single', startDate: day(1), endDate: day(3) } })).json()).id;
  // Someone else answers (that makes them a member) and writes in the chat.
  const otherCtx = await browser.newContext();
  await signIn(otherCtx, baseURL, 'Gerd');
  const poll = await (await otherCtx.request.get(`/api/polls/${pollId}`)).json();
  expect((await otherCtx.request.post(`/api/polls/${pollId}/instances/${poll.instance.id}/responses`, { headers, data: { entries: { [poll.dates[0]]: 'y' } } })).status()).toBe(201);
  expect((await otherCtx.request.post(`/api/polls/${pollId}/chat`, { headers, data: { body: 'Who brings snacks?' } })).status()).toBe(201);

  const page = await ownerCtx.newPage();
  const errors = watchErrors(page);
  await page.addInitScript(() => { try { localStorage.setItem('tour', JSON.stringify({ home: 9 })); } catch {} });
  await page.goto('/');
  const row = page.locator(`#hp_chat [data-chopen="${pollId}"]`);
  await expect(row).toContainText('Who brings snacks?');
  await expect(row.locator('.ch-ub')).toHaveText('1');
  await row.click();
  await expect(page.locator('#ch_pv')).toContainText('Who brings snacks?');
  await page.locator('#ch_pv input').fill('I will');
  await page.locator('#ch_pv input').press('Enter');
  await expect(page.locator('#ch_pv')).toContainText('I will');
  const chat = await (await otherCtx.request.get(`/api/polls/${pollId}/chat`)).json();
  expect(chat.messages.map((m) => m.body)).toContain('I will');
  const mine = (await (await ownerCtx.request.get('/api/me/polls')).json()).polls.find((p) => p.id === pollId);
  expect(mine.unread).toBe(0);
  // The poll icon opens the poll itself (not the preview, not the chat drawer).
  await page.locator(`#hp_chat .ch-go[href="?p=${pollId}"]`).click();
  await expect(page).toHaveURL(new RegExp(`[?]p=${pollId}$`));
  await expect(page.locator('h1')).toContainText('E2E chat poll');
  await expect(page.locator('#chatdrawer')).not.toHaveClass(/open/);
  expect(errors, errors.join('\n')).toEqual([]);
  await page.close(); await otherCtx.close();
}
