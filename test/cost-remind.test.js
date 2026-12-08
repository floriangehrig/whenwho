// Costs tab: reminding someone of what they still owe (POST /api/polls/:id/costs/remind). docs/features/costs.md
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { ORIGIN, allDays, answerAs, answerAsGuest, api, makePoll, signIn } from './helpers.js';

const costs = (p, as, headers = {}, rid = '') => api(`/api/polls/${p.id}/costs${rid ? '?rid=' + rid : ''}`, { as, headers });
const add = (p, as, body, headers = {}) => api(`/api/polls/${p.id}/costs`, { method: 'POST', as, body, headers });
// With email on (Resend stubbed), like test/mail-pitch.test.js.
async function remind(p, as, body, headers = {}, lang = 'en') {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}/api/polls/${p.id}/costs/remind`, { method: 'POST', body: JSON.stringify(body),
    headers: { origin: ORIGIN, 'x-lang': lang, 'content-type': 'application/json', ...(as ? { cookie: as.cookie } : {}), ...headers } }),
  { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
function catchMail() {
  const mails = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (!String(url).includes('/emails')) throw new Error('unexpected fetch ' + url);
    mails.push(...[].concat(JSON.parse(init.body)));
    return new Response(JSON.stringify({ id: 'x' }));
  });
  return mails;
}
afterEach(() => vi.restoreAllMocks());

// Olga (owner) paid €90 for Olga, Ben (account) and Chloe (guest with an address): Ben and Chloe owe Olga €30 each.
async function trip() {
  const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben');
  const p = await makePoll(olga);
  await answerAs(olga, p, allDays(p));
  await answerAs(ben, p, allDays(p));
  const chloe = await answerAsGuest(p, 'Chloe', allDays(p), { email: 'chloe@example.com' });
  const list = await costs(p, olga), pid = (n) => list.data.people.find((x) => x.name === n).id;
  const O = pid('Olga'), B = pid('Ben'), C = pid('Chloe');
  expect((await add(p, olga, { title: 'Cabin', amount: 9000, currency: 'EUR', paidBy: O, mode: 'equal', split: [{ p: O }, { p: B }, { p: C }] })).status).toBe(201);
  return { olga, ben, p, chloe, key: { 'x-edit-key': chloe.data.editKey }, rid: chloe.data.id, O, B, C };
}
const events = async (p) => (await env.DB.prepare("SELECT * FROM poll_events WHERE poll_id = ? AND kind = 'cost_remind'").bind(p.id).all()).results;

describe('cost reminders', () => {
  it('reminds an account by a tagged event and a guest by email with their personal link', async () => {
    const { olga, ben, p, B, C } = await trip();
    const r = await remind(p, olga, { from: B });
    expect(r.status).toBe(200); expect(r.data.via).toBe('push');
    const ev = (await events(p))[0];
    expect(ev.tagged).toBe(ben.id);
    expect(JSON.parse(ev.ref).l).toEqual([{ to: 'Olga', a: 3000, c: 'EUR' }]);
    // It's in Ben's bell, with the Costs tab.
    const bell = (await api('/api/me/bell', { as: ben })).data.items.find((x) => x.kind === 'cost_remind');
    expect(bell.text).toContain('Olga reminds you to settle up');
    expect(bell.text).toContain('€30.00 to Olga');
    expect(bell.href).toContain('tab=costs');
    const mails = catchMail();
    const g = await remind(p, olga, { from: C }, {}, 'de');
    expect(g.data.via).toBe('email');
    const m = mails.find((x) => x.to.includes('chloe@example.com')); // (the organiser gets the usual copy)
    expect(m.subject).toContain('Ausgleichen');
    expect(m.text).toMatch(/30,00\s€ an Olga/);
    expect(m.text).toMatch(/&tab=costs#k=/); // personal link, on the Costs tab
    expect(m.html).toMatch(/href="[^"]*&(amp;)?tab=costs#k=/);
  });
  it('sends once a day per person', async () => {
    const { olga, p, B } = await trip();
    expect((await remind(p, olga, { from: B })).status).toBe(200);
    const again = await remind(p, olga, { from: B });
    expect(again.status).toBe(429);
    expect(again.data.error).toBe('They were reminded today already');
  });
  it('lets whoever is owed remind, nobody else, and never the kitty or yourself', async () => {
    const { olga, ben, p, key, rid, O, B, C } = await trip();
    // Chloe (guest) owes Olga, not Ben: Ben can't remind her.
    expect((await remind(p, ben, { from: C })).status).toBe(400);
    // Chloe can't remind Ben either (he owes Olga), nor herself.
    expect((await remind(p, null, { rid, from: B }, key)).status).toBe(400);
    expect((await remind(p, null, { rid, from: C }, key)).status).toBe(400);
    expect((await remind(p, olga, { from: O })).status).toBe(400);
    expect((await remind(p, olga, { from: 'kitty' })).status).toBe(400);
    // Someone without a place in the poll can't.
    const eve = await signIn(undefined, 'Eve');
    expect((await remind(p, eve, { from: B })).status).toBe(403);
    // Ben pays Olga; then there's nothing left to remind him of.
    await add(p, ben, { kind: 'pay', amount: 3000, currency: 'EUR', paidBy: B, split: [{ p: O, w: 3000 }] });
    expect((await remind(p, olga, { from: B })).status).toBe(400);
  });
  it('says when someone can’t be reached and lets you try again', async () => {
    const { olga, p, O } = await trip();
    const dan = await answerAsGuest(p, 'Dan', allDays(p)); // no address, no account
    const D = (await costs(p, olga)).data.people.find((x) => x.name === 'Dan').id;
    await add(p, olga, { title: 'Fuel', amount: 1000, currency: 'EUR', paidBy: O, mode: 'equal', split: [{ p: D }] });
    const r = await remind(p, olga, { from: D });
    expect(r.status).toBe(200); expect(r.data).toEqual({ ok: false, reach: false });
    expect(dan.status).toBe(201);
    expect((await remind(p, olga, { from: D })).data.reach).toBe(false); // not throttled
  });
});
