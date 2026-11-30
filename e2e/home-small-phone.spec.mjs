// Home on small phones, in German (the longest texts): nothing in the card headers, the tab switch or the To do / Chats switch overlaps.
import { expect, test } from '@playwright/test';
import { signIn } from './helpers.mjs';

const day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('home headers and switches fit small phones in German', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext({ locale: 'de-DE' });
  await signIn(ctx, baseURL, 'Olga');
  const headers = { origin: baseURL };
  const id = (await (await ctx.request.post('/api/polls', { headers, data: { title: 'Offsite', kind: 'single', startDate: day(1), endDate: day(5), deadline: day(2) } })).json()).id;
  const other = await browser.newContext();
  await signIn(other, baseURL, 'Gerd');
  const poll = await (await other.request.get(`/api/polls/${id}`)).json();
  expect((await other.request.post(`/api/polls/${id}/instances/${poll.instance.id}/responses`, { headers, data: { entries: { [poll.dates[0]]: 'y' } } })).status()).toBe(201);
  expect((await other.request.post(`/api/polls/${id}/chat`, { headers, data: { body: 'Wer bringt Snacks?' } })).status()).toBe(201);

  for (const width of [320, 360, 375, 390, 412]) {
    const c = await browser.newContext({ viewport: { width, height: 780 }, isMobile: true, hasTouch: true, locale: 'de-DE', storageState: await ctx.storageState() });
    const page = await c.newPage();
    await page.addInitScript(() => { try { localStorage.setItem('tour', JSON.stringify({ home: 9 })); localStorage.setItem('nudge', JSON.stringify({ off: 1 })); } catch {} });
    await page.goto('/');
    await expect(page.locator('.htabs a.on .hbadge')).toBeVisible();
    for (const pane of ['todo', 'chat']) {
      await page.locator(`[data-ipane="${pane}"]`).click();
      await expect(page.locator(`#hp_${pane}`)).toBeVisible();
      const bad = await page.evaluate(() => {
        const out = [], box = (e) => e.getBoundingClientRect(), seen = (e) => e.getClientRects().length > 0;
        const rows = [...document.querySelectorAll('#hp_upc>.hsc-h,#hp_todo>.hsc-h,#hp_chat>.hsc-h,.htabs,#ipane .seg')].filter(seen);
        for (const r of rows) {
          const items = [...r.querySelectorAll('.hsc-ic,h2,.tip,.pill,.ch-seg button,.up-hr>*,.hsc-chev,.htabs a>*,[data-ipane]>*')].filter(seen);
          for (let i = 0; i < items.length; i++) {
            const a = box(items[i]), name = (e) => e.className + ':' + e.textContent.slice(0, 12), p = items[i].closest('a,[data-ipane]');
            if (p && r.contains(p) && (a.left < box(p).left - 0.5 || a.right > box(p).right + 0.5)) out.push(`${name(items[i])} spills out`);
            if (items[i].tagName === 'H2' && items[i].scrollWidth > items[i].clientWidth + 1) out.push(`${name(items[i])} cut off`);
            for (const o of items.slice(i + 1)) {
              if (items[i].contains(o)) continue;
              const b = box(o);
              if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${name(items[i])} overlaps ${name(o)}`);
            }
          }
        }
        if (document.documentElement.scrollWidth > innerWidth + 1) out.push('scrolls sideways');
        return out;
      });
      if (process.env.SHOT) await page.screenshot({ path: `n-${width}-${pane}.png` });
      expect.soft(bad, `${width} px, ${pane}`).toEqual([]);
    }
    await c.close();
  }
  await ctx.close(); await other.close();
});
