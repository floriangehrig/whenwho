// Motion (docs/design.md): tabs, segmented controls and pagers animate on a click, never on a redraw, and not with reduced motion.
import { expect, test } from '@playwright/test';
import { openTab, quiet, signIn, watchErrors } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
// Clicks `sel`, then reads what is animating one frame later (script animations only, not CSS transitions).
const clickAndLook = (page, sel) => page.evaluate(async (q) => {
  document.querySelector(q).click();
  const running = () => document.getAnimations().filter((a) => a.constructor === Animation);
  const atOnce = running().length;
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  return { n: Math.max(atOnce, running().length), pseudo: running().some((a) => a.effect.pseudoElement === '::after'),
    thumb: !!document.querySelector('.mo-thumb'),
    two: [...document.querySelectorAll('.mo-glide>:not(.on):not(.mo-thumb)')].some((x) => getComputedStyle(x).backgroundColor !== 'rgba(0, 0, 0, 0)'), width: document.documentElement.scrollWidth };
}, sel);
const settled = (page) => expect.poll(() => page.evaluate(() => document.querySelectorAll('.mo-thumb,.mo-glide').length)).toBe(0);

async function setUp(browser, baseURL, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true, ...opts });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E motion', kind: 'single', startDate: day(1), endDate: day(50) } })).json();
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const ans = await ctx.request.post(`/api/polls/${id}/instances/${iid}/responses`, { headers: { origin: baseURL }, data: { name: 'Olga', entries: { [day(1)]: 'y', [day(45)]: 'y' } } });
  expect(ans.ok(), await ans.text()).toBe(true);
  const page = await ctx.newPage();
  return { ctx, page, id, errs: watchErrors(page) };
}

test('motion: tabs, segments and pagers animate, stay inside the phone width and clean up', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL);
  await page.goto(`/?p=${id}`);
  await expect(page.locator('[data-tab="group"]')).toBeVisible();

  // Poll tabs: pane and underline (Meetings: always in the bar on a phone; later tabs can be under More there).
  let r = await clickAndLook(page, '.atabs > [data-atab="meetings"]');
  expect(r.n).toBeGreaterThan(0); expect(r.pseudo).toBe(true); expect(r.width).toBeLessThanOrEqual(360);
  await expect(page.locator('#pane-meetings')).toBeVisible();

  // Tapping quickly ends on the last tab.
  await page.evaluate(() => ['meetings', 'questions', 'settings', 'answers'].forEach((k) => document.querySelector(`[data-atab="${k}"]`).click()));
  await expect(page.locator('#pane-answers')).toBeVisible();
  await expect(page.locator('#pane-settings')).toBeHidden();
  await expect(page.locator('.atabs .on')).toHaveAttribute('data-atab', 'answers');

  // My answer / Results: thumb and content; the button looks as without motion afterwards.
  const from = await page.locator('.ws-views .on').first().getAttribute('data-tab');
  const other = from === 'mine' ? 'group' : 'mine';
  r = await clickAndLook(page, `[data-tab="${other}"]`);
  expect(r.thumb).toBe(true); expect(r.two).toBe(false); expect(r.width).toBeLessThanOrEqual(360);
  await settled(page);
  await expect(page.locator(`[data-tab="${other}"]`)).toHaveClass(/on/);
  await page.evaluate(() => ['mine', 'group', 'mine', 'group', 'mine'].forEach((k) => document.querySelector(`[data-tab="${k}"]`).click()));
  await settled(page);
  await expect(page.locator('[data-tab="mine"]')).toHaveClass(/on/);

  // Month pager.
  r = await clickAndLook(page, '#body [data-mon="1"]');
  expect(r.n).toBeGreaterThan(0); expect(r.width).toBeLessThanOrEqual(360);

  // A redraw starts nothing.
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('[data-tab="group"]').click());
  await page.locator('#body .day[data-ov]').first().click();
  await expect(page.locator('#body .dpanel')).toBeVisible();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return { open: !!document.querySelector('#body .dpanel'), n: document.getAnimations().filter((x) => x.constructor === Animation).length }; })).toEqual({ open: false, n: 0 });

  // Home tabs, also after Back.
  await page.goto('/');
  await expect(page.locator('.htabs')).toBeVisible();
  r = await clickAndLook(page, '[data-hgo="polls"]');
  expect(r.thumb).toBe(true); expect(r.two).toBe(false); expect(r.width).toBeLessThanOrEqual(360);
  await settled(page);
  await page.goBack();
  await expect(page.locator('[data-hgo="inbox"]')).toHaveAttribute('aria-current', 'page');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// Clicks `sel` (twice when `twice`, one frame apart), then notes the height of `what` every frame until nothing slides any more.
const slideLook = (page, sel, what, twice = false) => page.evaluate(async ([q, w, tw]) => {
  const frame = () => new Promise((r) => requestAnimationFrame(r)), h = () => { const el = document.querySelector(w); return el ? Math.round(el.getBoundingClientRect().height) : 0; };
  const hs = [h()]; document.querySelector(q).click();
  if (tw) { await frame(); hs.push(h()); document.querySelector(q).click(); }
  let ghosts = 0, bad = 0;
  for (let i = 0; i < 60; i++) { await frame(); hs.push(h());
    document.querySelectorAll('.mo-ghost').forEach((g) => { ghosts++; if (g.querySelector('[id],[data-mcd],[name]') || !g.inert) bad++; });
    if (i > 2 && !document.getAnimations().some((a) => a.constructor === Animation)) break; }
  return { hs, ghosts, bad, left: document.querySelectorAll('.mo-ghost').length, width: document.documentElement.scrollWidth };
}, [sel, what, twice]);
const between = (hs) => hs.filter((x) => x > Math.min(hs[0], hs[hs.length - 1]) + 2 && x < Math.max(hs[0], hs[hs.length - 1]) - 2).length;

test('motion: folds and sections slide down and up, also when tapped twice quickly', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL);
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const put = await ctx.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: { meetings: [
    { id: 'mtgA', date: day(2), start: 19, end: 22, participants: 'all', title: 'Dinner', location: 'Town hall' },
    { id: 'mtgB', date: day(3), start: 12, end: 13, participants: 'all', title: 'Lunch' }] } });
  expect(put.status(), await put.text()).toBe(200);
  await page.goto(`/?p=${id}&tab=meetings`);
  const row = '[data-mtg="mtgB"]', head = '[data-mcd="mtgB"]';
  await expect(page.locator(head)).toBeVisible();
  await page.evaluate(() => { const o = document.querySelector('.mcd.open [data-mcd]'); if (o) o.click(); });
  await expect(page.locator('.mcd.open')).toHaveCount(0);
  await page.waitForTimeout(400);

  // Opening slides the row's body down: the row passes through heights in between.
  let r = await slideLook(page, head, row);
  expect(r.hs[r.hs.length - 1]).toBeGreaterThan(r.hs[0] + 20); expect(between(r.hs)).toBeGreaterThan(1); expect(r.width).toBeLessThanOrEqual(360);
  await expect(page.locator(`${row} .mcd-b`)).toBeVisible();
  // Closing: a copy of the body (no ids, data-* or names; can't be tapped) slides up and is removed.
  r = await slideLook(page, head, row);
  expect(r.ghosts).toBeGreaterThan(0); expect(r.bad).toBe(0); expect(r.left).toBe(0); expect(between(r.hs)).toBeGreaterThan(1);
  await expect(page.locator(`${row} .mcd-b`)).toHaveCount(0);
  // Two quick taps end closed, with no copy left.
  r = await slideLook(page, head, row, true);
  expect(r.left).toBe(0); await expect(page.locator(`${row} .mcd-b`)).toHaveCount(0);

  // Settings sections (<details>): slide open, slide closed (open is removed at the end), a second tap turns it round.
  await page.locator('[data-atab="settings"]').click();
  const sec = '[data-sset="privacy"]', sum = `${sec} > summary`;
  await expect(page.locator(sec)).toBeVisible();
  const open = () => page.locator(sec).evaluate((d) => d.open);
  if (await open()) { await page.locator(sum).click(); await expect.poll(open).toBe(false); }
  r = await slideLook(page, sum, sec);
  expect(await open()).toBe(true); expect(between(r.hs)).toBeGreaterThan(1); expect(r.hs[r.hs.length - 1]).toBeGreaterThan(r.hs[0] + 20);
  const full = r.hs[r.hs.length - 1];
  r = await slideLook(page, sum, sec);
  expect(await open()).toBe(false); expect(between(r.hs)).toBeGreaterThan(1);
  r = await slideLook(page, sum, sec, true); // open, then close at once: ends closed
  expect(await open()).toBe(false);
  await page.locator(sum).click(); await page.waitForTimeout(30); await page.locator(sum).click(); await page.waitForTimeout(30); await page.locator(sum).click();
  await expect.poll(async () => (await open()) && Math.round(await page.locator(sec).evaluate((d) => d.getBoundingClientRect().height))).toBe(full);
  // Closing, then something inside gets focus (Save showing a problem): it stays open.
  await page.locator(sum).click();
  await page.locator(sec).evaluate((d) => d.querySelector('input:not([type=hidden]),select,textarea,button:not(summary *)').focus());
  await page.waitForTimeout(500); expect(await open()).toBe(true);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// Follows `what` for a few frames after `act` runs in the page: its top edge, whether it shows, and which CSS properties transition.
const follow = (page, act, what) => page.evaluate(async ([a, w]) => {
  const frame = () => new Promise((r) => requestAnimationFrame(r)), out = [];
  const look = () => { const el = document.querySelector(w), vis = !!el && el.getClientRects().length > 0;
    out.push({ vis, top: vis ? Math.round(el.getBoundingClientRect().top) : null, props: el ? el.getAnimations().map((x) => x.transitionProperty || 'js').join(',') : '' }); };
  look(); new Function(a)(); for (let i = 0; i < 30; i++) { await frame(); look(); } return out;
}, [act, what]);
const swipeDown = (sel) => `const el=document.querySelector('${sel}'), r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+20;
  const tp=(y)=>new Touch({identifier:1,target:el,clientX:x,clientY:y});
  el.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,cancelable:true,touches:[tp(y)],changedTouches:[tp(y)]}));
  for(const d of [20,80,200,320]) el.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,cancelable:true,touches:[tp(y+d)],changedTouches:[tp(y+d)]}));
  el.dispatchEvent(new TouchEvent('touchend',{bubbles:true,cancelable:true,touches:[],changedTouches:[tp(y+320)]}));`;

test('motion: dialogs, menus and the day panel come and go', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL);
  await page.goto(`/?p=${id}`);
  await expect(page.locator('#pbell')).toBeVisible();
  // Phone: the dialog slides up as a sheet, and back down when closed (it stays visible while it goes).
  let f = await follow(page, "document.getElementById('pbell').click()", 'dialog.dlg[open]');
  expect(f.some((x) => /translate/.test(x.props))).toBe(true);
  const tops = f.filter((x) => x.vis).map((x) => x.top); expect(tops[0]).toBeGreaterThan(tops[tops.length - 1]);
  await page.waitForTimeout(400);
  f = await follow(page, "document.querySelector('dialog.dlg[open]').close()", 'dialog.dlg');
  expect(f[1].vis).toBe(true); expect(f[1].top).toBeGreaterThanOrEqual(f[0].top); expect(f[f.length - 1].vis).toBe(false);
  // Swiped closed: it never comes back up on its way out.
  await page.locator('#pbell').click(); await page.waitForTimeout(400);
  const top0 = await page.locator('dialog.dlg[open]').evaluate((d) => d.getBoundingClientRect().top);
  f = await follow(page, swipeDown('dialog.dlg[open] .dlg-h'), 'dialog.dlg');
  const down = f.findIndex((x) => x.vis && x.top > top0 + 50);
  expect(down).toBeGreaterThanOrEqual(0); expect(f.slice(down).filter((x) => x.vis).every((x) => x.top > top0 + 50)).toBe(true); expect(f[f.length - 1].vis).toBe(false);
  await expect(page.locator('dialog.dlg[open]')).toHaveCount(0);

  // Menus pop out of their button when tapped open.
  const r = await clickAndLook(page, '.langdd > summary');
  expect(r.n).toBeGreaterThan(0);
  await page.keyboard.press('Escape'); await page.evaluate(() => { const d = document.querySelector('.langdd'); if (d) d.open = false; });

  // Day panel: closing it slides it away (a copy that is then removed), on phones down off the screen.
  await page.locator('[data-tab="group"]').click();
  await page.locator('#body .day[data-ov]').first().click();
  await expect(page.locator('#dpanel')).toBeVisible(); await page.waitForTimeout(400);
  f = await follow(page, "document.querySelector('#dpanel .dp-h [data-ov]:not(.dp-nav)').click()", '.dpanel.mo-ghost');
  expect(f.some((x) => x.vis)).toBe(true); expect(f[f.length - 1].vis).toBe(false);
  const g = f.filter((x) => x.vis).map((x) => x.top); expect(g[g.length - 1]).toBeGreaterThan(g[0]);
  await expect(page.locator('#dpanel')).toHaveCount(0);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

test('motion: dialogs grow in on wide screens', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL, { viewport: { width: 1200, height: 800 }, hasTouch: false });
  await page.goto(`/?p=${id}`);
  await expect(page.locator('#pbell')).toBeVisible();
  const f = await follow(page, "document.getElementById('pbell').click()", 'dialog.dlg[open]');
  expect(f.some((x) => /scale/.test(x.props))).toBe(true); expect(f.some((x) => /translate/.test(x.props))).toBe(false);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

test('motion: none with reduced motion', async ({ browser, baseURL }) => {
  const { ctx, page, id, errs } = await setUp(browser, baseURL, { reducedMotion: 'reduce' });
  await page.goto(`/?p=${id}`);
  await expect(page.locator('[data-tab="group"]')).toBeVisible();
  for (const sel of ['[data-atab="people"]', '[data-atab="answers"]', '[data-tab="group"]', '[data-tab="mine"]', '#body [data-mon="1"]']) {
    const r = await clickAndLook(page, sel);
    expect(r.n, sel).toBe(0); expect(r.thumb, sel).toBe(false);
  }
  await page.locator('[data-atab="settings"]').click();
  const d = page.locator('[data-sset="privacy"]'), was = await d.evaluate((x) => x.open);
  const r = await clickAndLook(page, '[data-sset="privacy"] > summary');
  expect(r.n).toBe(0); expect(await d.evaluate((x) => x.open)).toBe(!was);
  // Dialogs and menus too.
  await page.locator('#pbell').click();
  expect(await page.locator('dialog.dlg[open]').evaluate((x) => x.getAnimations().length)).toBe(0);
  await page.keyboard.press('Escape'); await expect(page.locator('dialog.dlg[open]')).toHaveCount(0);
  expect((await clickAndLook(page, '.langdd > summary')).n).toBe(0);
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});

// Animations running on elements matching `sel` (script animations only).
const animOn = (page, sel) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((el) => el.getAnimations().some((a) => a.constructor === Animation)).length, sel);
test('motion: feedback on marking, sending, voting and ticking', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, hasTouch: true });
  await signIn(ctx, baseURL, 'Olga'); await quiet(ctx);
  const { id } = await (await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E feedback', kind: 'single', startDate: day(1), endDate: day(6) } })).json();
  const iid = (await (await ctx.request.get(`/api/polls/${id}`)).json()).instance.id;
  const qs = await ctx.request.patch(`/api/polls/${id}/instances/${iid}`, { headers: { origin: baseURL }, data: { questions: [
    { type: 'radio', label: 'Where?', options: [{ label: 'Park' }, { label: 'Beach' }] },
    { type: 'signup', label: 'Who brings what?', options: [{ label: 'Salad' }] }] } });
  expect(qs.ok(), await qs.text()).toBe(true);
  const page = await ctx.newPage(); const errs = watchErrors(page);
  await page.goto(`/?p=${id}`);
  await page.locator('[data-tab="mine"]').click();
  await page.waitForTimeout(400);

  // A tapped day pops; the others stay still.
  const cell = page.locator('#dgrid .day[data-day]').first(), k = await cell.getAttribute('data-day');
  await cell.click();
  expect(await animOn(page, `#dgrid .day[data-day="${k}"]`)).toBe(1);
  expect(await animOn(page, '#dgrid .day[data-day]')).toBe(1);

  // Send: the icon flies, the check draws, the first answer gets confetti that is gone afterwards.
  if (await page.locator('#name').isVisible()) await page.locator('#name').fill('Olga');
  await page.locator('#saveBtn').click();
  await expect(page.locator('.mo-conf')).toHaveCount(1);
  expect(await animOn(page, '#status svg path')).toBeGreaterThan(0);
  await expect(page.locator('#status')).toHaveClass(/ok/);
  await expect(page.locator('.mo-conf')).toHaveCount(0, { timeout: 3000 });
  // Sending again (an update) has no confetti.
  await page.locator('#dgrid .day[data-day]').nth(1).click();
  await page.locator('#saveBtn').click();
  await expect(page.locator('#status')).toHaveClass(/ok/);
  await expect(page.locator('.mo-conf')).toHaveCount(0);

  // Results: the bars grow the first time only.
  await page.waitForTimeout(500);
  await page.locator('[data-tab="group"]').click();
  expect(await animOn(page, '#body .ratio i')).toBeGreaterThan(0);
  await page.waitForTimeout(800);
  await page.locator('[data-tab="mine"]').click(); await page.locator('[data-tab="group"]').click();
  expect(await animOn(page, '#body .ratio i')).toBe(0);

  // A vote's bar grows to its new width; a ticked to-do draws its check.
  await page.goto(`/?p=${id}&tab=questions`);
  const park = page.locator('.qopt', { hasText: 'Park' });
  await expect(park).toBeVisible();
  await park.locator('.qpick').click();
  await page.locator('[data-qsend]').first().click();
  await expect.poll(() => page.evaluate(() => document.getAnimations().some((a) => a.effect.pseudoElement === '::before' && a.effect.target.closest('.qopt')))).toBe(true);
  await openTab(page, 'lists'); // to-do lists have their own tab (under More on a phone)
  const salad = page.locator('.qopt.tk', { hasText: 'Salad' });
  await salad.locator('[data-qtask="claim"]').click();
  await expect(salad.locator('.tk-ck.mine')).toBeVisible();
  await salad.locator('.tk-ck').click();
  await expect(salad.locator('.tk-ck')).toHaveAttribute('aria-checked', 'true');
  expect(await animOn(page, '.qopt.tk .tk-ck.on, .qopt.tk .tk-ck.on path')).toBeGreaterThan(0);

  // A new chat message rises in; one already there stays still.
  await page.locator('[data-chatopen]').click();
  await expect(page.locator('#chatin')).toBeVisible();
  await page.waitForTimeout(500);
  await page.locator('#chatin').fill('Hello there'); await page.locator('#chatin').press('Enter');
  expect(await animOn(page, '#chatbox .msg[data-mid]')).toBe(1);
  await expect(page.locator('#chatbox .msg:not(.pending)')).toHaveCount(1);
  await page.locator('#chatin').fill('Second'); await page.locator('#chatin').press('Enter');
  expect(await animOn(page, '#chatbox .msg[data-mid]')).toBe(1);
  await page.locator('#chatdrawer [data-chatclose]:visible').first().click();

  // The theme icon turns.
  await page.locator('.themedd > summary').click();
  await page.locator('[data-settheme="dark"]').click();
  expect(await animOn(page, '.themeb svg')).toBe(1);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => document.querySelectorAll('.mo-conf').length)).toBe(0);

  // Home: a tab's number that changes while the page is open pops; the first time it is shown it doesn't.
  await ctx.request.post('/api/polls', { headers: { origin: baseURL }, data: { title: 'E2E second', kind: 'single', startDate: day(1), endDate: day(3) } });
  await page.goto('/');
  await expect(page.locator('[data-hbadge="polls"]')).toHaveText('2');
  await page.waitForTimeout(800);
  expect(await animOn(page, '[data-hbadge]')).toBe(0);
  await page.locator('[data-hgo="polls"]').click();
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => { document.querySelector('[data-hphide]').click();
    return [...document.querySelectorAll('[data-hbadge="polls"]')].filter((el) => el.getAnimations().length).length; })).toBe(1);
  await expect(page.locator('[data-hbadge="polls"]')).toHaveText('1');
  expect(errs, errs.join('\n')).toEqual([]);
  await ctx.close();
});
