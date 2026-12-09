// Lists apart from questions, and a list with every meeting (docs/features/todos.md → Lists for every meeting): the owner sets up a
// Rehearsal list in Settings → Lists with Everyone items and items for Leo and Matze; Leo finds his part on the meeting card under Bring.
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const SHOTS = process.env.E2E_SHOTS;
const setLang = (ctx, l) => ctx.addInitScript((x) => { try { localStorage.setItem('lang', JSON.stringify(x)); } catch { /* blocked */ } }, l);

test('Settings → Lists: a Rehearsal list with people; Bring tab on the meeting (de, 360 px)', async ({ browser, baseURL }) => {
  const owner = await browser.newContext();
  await signIn(owner, baseURL, 'Olga');
  await quiet(owner); await setLang(owner, 'de');
  const made = await owner.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E band', kind: 'single', startDate: day(1), endDate: day(5) } });
  expect(made.status()).toBe(201);
  const id = (await made.json()).id;
  const g0 = await (await owner.request.get(`/api/polls/${id}`)).json();
  const iid = g0.instance.id;
  expect((await owner.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL },
    data: { meetings: [{ id: 'mtgR', date: day(2), start: 19, end: 22, participants: 'all', title: 'Rehearsal' }] } })).status()).toBe(200);
  // Leo and Matze answer, so they are people of the poll.
  const leo = await browser.newContext(), matze = await browser.newContext();
  await signIn(leo, baseURL, 'Leo'); await signIn(matze, baseURL, 'Matze');
  for (const c of [leo, matze]) {
    const r = await c.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers: { origin: baseURL }, data: { entries: Object.fromEntries(g0.dates.map((d) => [d, 'y'])) } });
    expect(r.ok()).toBe(true);
  }

  const page = await owner.newPage();
  const errs = watchErrors(page);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`/?p=${id}`);
  await openTab(page, 'settings');
  // Questions offer no list any more.
  const qs = page.locator('[data-sset="questions"]');
  await qs.locator('summary').first().click();
  await qs.locator('#s_mqt .mqt-add > summary').click();
  await expect(qs.locator('[data-mqtadd="signup"]')).toHaveCount(0);
  await qs.locator('#s_mqt .mqt-add > summary').click();
  await qs.locator('summary').first().click();
  // Settings → Lists: + List, name, Comes with Rehearsal, four items.
  const ls = page.locator('[data-sset="lists"]');
  await ls.locator('summary').first().click();
  await ls.locator('#sl_mqt [data-mqtadd="signup"]').click();
  await ls.locator('#sl_mql_0').fill('Probe');
  await ls.locator('[data-mqtmall="0:pick"]').click();
  await ls.locator('[data-mqtmeet="0:0"]').click();
  const items = [['Kopfhörer', 'each'], ['Mikro', 'Leo'], ['Verstärker', 'Matze'], ['Snacks', '']];
  for (const [i, [label, who]] of items.entries()) {
    await ls.locator('[data-mqtoadd="0"]').click();
    await ls.locator(`[data-mqto="0:${i}"]`).fill(label);
    const sel = ls.locator(`[data-mqtsl="0:${i}"]`);
    if (who === 'each' || who === '') await sel.selectOption(who);
    else await sel.selectOption({ label: who });
  }
  await expect(ls.locator('[data-mqtsl="0:1"]')).toHaveValue(/^p:/);
  await expect(ls.locator('#sl_mqt [data-mqtkind]')).toHaveCount(0); // no type switch on a list
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (SHOTS) await ls.screenshot({ path: `${SHOTS}/settings-lists.png` });
  await page.locator('#sf .setbar .btn.primary').click();
  await expect(page.locator('.toast').last()).toContainText(/gespeichert/i);
  const poll = await (await owner.request.get(`/api/polls/${id}`)).json();
  const tpl = poll.poll.meetQuestions.find((x) => x.type === 'signup');
  expect(tpl).toMatchObject({ label: 'Probe', meets: ['Rehearsal'] });
  expect(tpl.options.map((o) => [o.label, !!o.each, (o.to || []).length])).toEqual([['Kopfhörer', true, 0], ['Mikro', false, 1], ['Verstärker', false, 1], ['Snacks', false, 0]]);
  const copy = poll.instance.questions.find((x) => x.type === 'signup');
  expect(copy.link).toMatchObject({ to: 'meetings', ids: ['mtgR'] });

  // Leo: the meeting card opens on Bring (2 things to bring), Mic is his (locked), ticking it leaves 1.
  await setLang(leo, 'de'); await quiet(leo);
  const lp = await leo.newPage();
  const lerr = watchErrors(lp);
  await lp.setViewportSize({ width: 360, height: 800 });
  await lp.goto(`/?p=${id}&tab=meetings`);
  const card = lp.locator('[data-mtg="mtgR"]');
  const head = card.locator('[data-mcd="mtgR"]');
  await expect(head).toBeVisible();
  if ((await head.getAttribute('aria-expanded')) !== 'true') await head.click();
  const bring = card.locator('[data-mtabb="b"]');
  await expect(bring).toHaveAttribute('aria-selected', 'true');
  await expect(bring).toContainText('Mitbringen');
  await expect(bring.locator('.count')).toHaveText('2');
  await expect(card.locator('[data-mtabb="q"]')).toHaveCount(0); // the list isn't a question
  const mic = card.locator('.qopt.tk', { hasText: 'Mikro' });
  await expect(mic.locator('.tk-lk')).toBeVisible();
  await mic.locator('.tk-ck').click();
  await expect(mic.locator('.tk-ck')).toHaveAttribute('aria-checked', 'true');
  await expect(bring.locator('.count')).toHaveText('1');
  expect(await lp.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  if (SHOTS) await card.screenshot({ path: `${SHOTS}/card-bring.png` });

  // The list's editor has no type switch and no questionnaire.
  await page.goto(`/?p=${id}&tab=lists`);
  await expect(page.locator('#pane-lists .qopt.tk').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.locator('#pane-lists [data-qedit]').first().evaluate((b) => b.click()); // ⋯ → Edit list

  await expect(page.locator('#qeForm')).toBeVisible();
  await expect(page.locator('#qeForm [data-qdd="type"], #qeForm .qetyp')).toHaveCount(0);
  await expect(page.locator('#qe_req')).toHaveCount(0);
  expect(errs).toEqual([]); expect(lerr).toEqual([]);
});
