// Settings → Questions holds the questions for every new meeting (also on one-off polls); Settings → Lists the lists, with slots;
// a to-do list fits a phone screen (docs/features/todos.md).
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('To-dos template in Settings → Questions, to-do list on a phone', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner);
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E picnic', kind: 'single', startDate: day(1), endDate: day(5) } });
  expect(made.status()).toBe(201);
  const id = (await made.json()).id;
  const page = await owner.newPage();
  const errs = watchErrors(page);

  // Settings → Lists (not Questions): add a list template with one item for 2 people.
  await page.goto(`/?p=${id}`);
  await openTab(page, 'settings');
  const qsec = page.locator('[data-sset="questions"]'), sec = page.locator('[data-sset="lists"]');
  await qsec.locator('summary').first().click();
  await qsec.locator('.mqt-add > summary').click();
  await expect(qsec.locator('[data-mqtadd="signup"]')).toHaveCount(0); // questions offer no lists
  await qsec.locator('.mqt-add > summary').click();
  await qsec.locator('summary').first().click();
  await sec.locator('summary').first().click();
  await expect(sec.locator('#sl_mqt')).toBeVisible();
  await expect(page.locator('[data-sset="meetdef"] #sl_mqt')).toHaveCount(0);
  await sec.locator('[data-mqtadd="signup"]').click();
  await sec.locator('#sl_mql_0').fill('Who brings what?');
  await sec.locator('[data-mqtoadd="0"]').click();
  await sec.locator('[data-mqto="0:0"]').fill('Drinks');
  await sec.locator('[data-mqtsl="0:0"]').selectOption('2');
  await page.locator('#sf .setbar .btn.primary').click();
  await expect(page.locator('.toast').last()).toContainText('Settings saved');
  const poll = await (await owner.request.get(`/api/polls/${id}`)).json();
  expect(poll.poll.meetQuestions[0]).toMatchObject({ type: 'signup', options: [{ label: 'Drinks', slots: 2 }] });

  // Reopened: the list row is closed and says what it is; in Questions one row is open at a time and an option-less question
  // opens its own row on Save.
  for (const [w, lang] of [[375, 'en'], [360, 'de']]) {
    await page.setViewportSize({ width: w, height: 800 });
    await page.evaluate((l) => localStorage.setItem('lang', JSON.stringify(l)), lang);
    await page.goto(`/?p=${id}&tab=settings`);
    await openTab(page, 'settings');
    if (!await sec.evaluate((d) => d.open)) await sec.locator('summary').first().click();
    const lrow = (i) => sec.locator(`#sl_mqt [data-mqtopen="${i}"]`);
    await expect(lrow(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(lrow(0)).toContainText(lang === 'de' ? /1\sEintrag/ : /1\sitem/);
    await expect(sec.locator('#sl_mqt [data-mqto]')).toHaveCount(0);
    await lrow(0).click();
    await expect(sec.locator('[data-mqto="0:0"]')).toHaveValue('Drinks');
    await expect(lrow(0)).toBeFocused();
    await lrow(0).click();
    if (!await qsec.evaluate((d) => d.open)) await qsec.locator('summary').first().click();
    const row = (i) => qsec.locator(`#s_mqt [data-mqtopen="${i}"]`);
    await qsec.locator('.mqt-add > summary').click();
    await qsec.locator('[data-mqtadd="yesno"]').click();
    await qsec.locator('#s_mql_0').fill('Coming by car?');
    await qsec.locator('.mqt-add > summary').click();
    await qsec.locator('[data-mqtadd="radio"]').click();
    await expect(row(1)).toHaveAttribute('aria-expanded', 'true');
    await expect(row(0)).toHaveAttribute('aria-expanded', 'false');
    await expect(qsec.locator('#s_mql_1')).toBeFocused();
    await qsec.locator('#s_mql_1').fill('A rather long question about which of the many restaurants we should go to');
    await expect(row(1)).toContainText('A rather long question');
    while (await qsec.locator('[data-mqtorm^="1:"]').count()) await qsec.locator('[data-mqtorm^="1:"]').first().click();
    await row(0).click();
    await qsec.locator('summary').first().click(); // fold the section: Save has to show the problem
    await page.locator('#sf .setbar .btn.primary').click();
    await expect(qsec.locator('#s_mql_1')).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(w);
    // Removing the open row closes it and updates the count.
    await qsec.locator('#s_mqt').evaluate((b) => b.querySelector('[data-mqtopen="0"]').click());
    await qsec.locator('[data-mqtrm="0"]').click();
    await expect(qsec.locator('#s_mqt [data-mqtopen]')).toHaveCount(1);
    await expect(qsec.locator('#s_mqt_of')).toHaveText(lang === 'de' ? '1 von 8' : '1 of 8');
  }
  await page.evaluate(() => localStorage.setItem('lang', '"en"'));

  // A to-do list on a 375px phone: no sideways scrolling, the item text gets the whole row.
  const iid = poll.instance.id;
  const long = 'A very long to-do that would get squeezed on a small phone screen';
  const put = await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL },
    data: { questions: [{ type: 'signup', label: 'Who brings what?', options: [{ label: long, slots: 2 }, { label: 'Bread' }] }] } });
  expect(put.status()).toBe(200);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto(`/?p=${id}&tab=questions`);
  const row = page.locator('.qopt.tk', { hasText: long });
  await row.locator('[data-qtask="claim"]').click();
  await expect(row.locator('[data-qtask="drop"]')).toBeVisible();
  const m = await row.evaluate((el) => {
    const r = el.getBoundingClientRect(), text = el.querySelector('.tk-l').getBoundingClientRect(), drop = el.querySelector('[data-qtask="drop"]').getBoundingClientRect();
    return { right: r.right, textW: text.width, dropIn: drop.right <= r.right + 0.5, dropH: drop.height, scroll: document.documentElement.scrollWidth };
  });
  expect(m.scroll).toBeLessThanOrEqual(375);
  expect(m.textW).toBeGreaterThan(180); // the text keeps most of the row: small actions next to it
  expect(m.dropIn).toBe(true);
  expect(m.dropH).toBeGreaterThanOrEqual(36);
  expect(errs).toEqual([]);
});
