// Costs tab: "how to pay me" per person (PUT /api/polls/:id/costs/pay), shown in the list and in cost reminders. docs/features/costs.md
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { ORIGIN, allDays, answerAs, answerAsGuest, api, makePoll, signIn } from './helpers.js';

const costs = (p, as, headers = {}, rid = '') => api(`/api/polls/${p.id}/costs${rid ? '?rid=' + rid : ''}`, { as, headers });
const setPay = (p, as, body, headers = {}) => api(`/api/polls/${p.id}/costs/pay`, { method: 'PUT', as, body, headers });
async function remind(p, as, body) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}/api/polls/${p.id}/costs/remind`, { method: 'POST', body: JSON.stringify(body),
    headers: { origin: ORIGIN, 'x-lang': 'en', 'content-type': 'application/json', cookie: as.cookie } }),
  { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
afterEach(() => vi.restoreAllMocks());

// Olga (owner) paid €90 for Olga, Ben (account) and Chloe (guest with an address).
async function trip() {
  const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben');
  const p = await makePoll(olga);
  await answerAs(olga, p, allDays(p));
  await answerAs(ben, p, allDays(p));
  const chloe = await answerAsGuest(p, 'Chloe', allDays(p), { email: 'chloe@example.com' });
  const list = await costs(p, olga), pid = (n) => list.data.people.find((x) => x.name === n).id;
  const O = pid('Olga'), B = pid('Ben'), C = pid('Chloe');
  await api(`/api/polls/${p.id}/costs`, { method: 'POST', as: olga, body: { title: 'Cabin', amount: 9000, currency: 'EUR', paidBy: O, mode: 'equal', split: [{ p: O }, { p: B }, { p: C }] } });
  return { olga, ben, p, key: { 'x-edit-key': chloe.data.editKey }, rid: chloe.data.id, O, B, C };
}

describe('how to pay me', () => {
  it('saves my own note, shows it to others, clears it when empty', async () => {
    const { olga, ben, p, O } = await trip();
    const r = await setPay(p, olga, { note: '  paypal.me/olga\nthanks ' });
    expect(r.status).toBe(200); expect(r.data.pay).toBe('paypal.me/olga thanks');
    expect((await costs(p, ben)).data.people.find((x) => x.id === O).pay).toBe('paypal.me/olga thanks');
    expect((await setPay(p, olga, { note: '' })).status).toBe(200);
    expect((await costs(p, ben)).data.people.find((x) => x.id === O).pay).toBeUndefined();
  });
  it('works for a guest with their edit key, refuses strangers and long notes', async () => {
    const { olga, p, key, rid, C } = await trip();
    expect((await setPay(p, null, { rid, note: 'IBAN DE00 1234' }, key)).status).toBe(200);
    expect((await costs(p, olga)).data.people.find((x) => x.id === C).pay).toBe('IBAN DE00 1234');
    expect((await setPay(p, null, { rid, note: 'x' })).status).toBe(403); // no edit key: not her
    const eve = await signIn(undefined, 'Eve');
    expect((await setPay(p, eve, { note: 'paypal.me/eve' })).status).toBe(403);
    expect((await setPay(p, olga, { note: 'x'.repeat(201) })).status).toBe(400);
  });
  it('puts the receiver\'s note into the reminder email', async () => {
    const { olga, p, C } = await trip();
    await setPay(p, olga, { note: 'https://paypal.me/olga' });
    const mails = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => { mails.push(...[].concat(JSON.parse(init.body))); return new Response('{"id":"x"}'); });
    expect((await remind(p, olga, { from: C })).data.via).toBe('email');
    const m = mails.find((x) => x.to.includes('chloe@example.com'));
    expect(m.text).toContain('How to pay:\nOlga: https://paypal.me/olga');
    expect(m.html).toContain('<a href="https://paypal.me/olga"');
  });
});
