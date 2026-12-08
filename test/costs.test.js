// Costs tab: costs, splits, balances and settle-up payments (src/costs.js). docs/features/costs.md
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { balancesOf, coverOf, settleUp, sharesOf } from '../src/costs.js';
import { allDays, answerAs, answerAsGuest, api, makePoll, setCode, signIn } from './helpers.js';

const count = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).first('n')) || 0;
const costs = (p, as, headers = {}, rid = '') => api(`/api/polls/${p.id}/costs${rid ? '?rid=' + rid : ''}`, { as, headers });
const add = (p, as, body, headers = {}) => api(`/api/polls/${p.id}/costs`, { method: 'POST', as, body, headers });

// Owner Olga plus Ben (account) and guest Chloe, all answered.
async function trip(extra = {}) {
  const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben');
  const p = await makePoll(olga, extra);
  await answerAs(olga, p, allDays(p));
  await answerAs(ben, p, allDays(p));
  const chloe = await answerAsGuest(p, 'Chloe', allDays(p));
  const list = await costs(p, olga);
  const pid = (n) => list.data.people.find((x) => x.name === n).id;
  return { olga, ben, p, chloe, key: { 'x-edit-key': chloe.data.editKey }, rid: chloe.data.id, O: pid('Olga'), B: pid('Ben'), C: pid('Chloe') };
}

describe('cost maths', () => {
  it('splits equally with the spare cents going to the largest remainders', () => {
    const s = sharesOf({ amount: 1000, mode: 'equal', split: [{ p: 'a' }, { p: 'b' }, { p: 'c' }] });
    expect([...s.values()].reduce((x, y) => x + y)).toBe(1000);
    expect(s.get('a')).toBe(334); expect(s.get('b')).toBe(333); expect(s.get('c')).toBe(333);
  });
  it('splits by shares and by exact amounts', () => {
    const s = sharesOf({ amount: 1000, mode: 'shares', split: [{ p: 'a', w: 1 }, { p: 'b', w: 3 }] });
    expect(s.get('a')).toBe(250); expect(s.get('b')).toBe(750);
    const x = sharesOf({ amount: 1000, mode: 'exact', split: [{ p: 'a', w: 100 }, { p: 'b', w: 900 }] });
    expect(x.get('b')).toBe(900);
  });
  it('settles everyone with at most people - 1 payments, per currency', () => {
    // The example from the mockup: Ben paid the flat, the others owe him.
    const c = [
      { amount: 48000, currency: 'EUR', paid_by: 'B', mode: 'equal', split: [{ p: 'A' }, { p: 'B' }, { p: 'C' }, { p: 'D' }] },
      { amount: 9600, currency: 'EUR', paid_by: 'A', mode: 'equal', split: [{ p: 'A' }, { p: 'B' }, { p: 'C' }] },
      { amount: 15000, currency: 'EUR', paid_by: 'C', mode: 'equal', split: [{ p: 'A' }, { p: 'B' }, { p: 'C' }, { p: 'D' }] },
      { amount: 5440, currency: 'EUR', paid_by: 'D', mode: 'equal', split: [{ p: 'A' }, { p: 'B' }, { p: 'C' }, { p: 'D' }] },
      { amount: 3000, currency: 'GBP', paid_by: 'A', mode: 'equal', split: [{ p: 'A' }, { p: 'C' }] },
    ];
    const b = balancesOf(c);
    expect(Object.values(b.EUR).reduce((x, y) => x + y)).toBe(0);
    expect(b.EUR).toEqual({ A: -10710, B: 27690, C: -5310, D: -11670 });
    const s = settleUp(b);
    expect(s.filter((x) => x.currency === 'EUR')).toHaveLength(3);
    expect(s).toContainEqual({ from: 'C', to: 'A', amount: 1500, currency: 'GBP' });
    // Applying the payments leaves nobody owing anything.
    const after = balancesOf([...c, ...s.map((x) => ({ amount: x.amount, currency: x.currency, paid_by: x.from, kind: 'pay', mode: 'exact', split: [{ p: x.to, w: x.amount }] }))]);
    for (const cur of Object.values(after)) for (const v of Object.values(cur)) expect(v).toBe(0);
  });
  it('pairs people who owe exactly what someone else gets', () => {
    expect(settleUp({ EUR: { a: -500, b: -300, x: 300, y: 500 } })).toEqual([
      { from: 'a', to: 'y', amount: 500, currency: 'EUR' }, { from: 'b', to: 'x', amount: 300, currency: 'EUR' }]);
  });
});

describe('costs API', () => {
  it('lets the owner add costs and shows balances and the settle-up', async () => {
    const { olga, p, O, B, C } = await trip();
    const r = await add(p, olga, { title: 'Apartment', amount: 30000, currency: 'EUR', paidBy: O, mode: 'equal', split: [{ p: O }, { p: B }, { p: C }] });
    expect(r.status).toBe(201);
    expect(r.data.cost).toMatchObject({ title: 'Apartment', amount: 30000, paidBy: O, by: O });
    const l = await costs(p, olga);
    expect(l.data.balances.EUR).toEqual({ [O]: 20000, [B]: -10000, [C]: -10000 });
    expect(l.data.settle).toHaveLength(2);
    expect(l.data).toMatchObject({ me: O, can: true, editor: true });
    expect((await api(`/api/polls/${p.id}`, { as: olga })).data.costs).toEqual({ n: 1, last: null }); // last: only costs others added
  });

  it('lets a guest add their own cost with their answer’s edit key, and record a payment', async () => {
    const { olga, p, key, rid, O, C } = await trip();
    const r = await add(p, null, { rid, title: 'Groceries', amount: 900, currency: 'EUR', paidBy: C, split: [{ p: O }, { p: C }] }, key);
    expect(r.status).toBe(201);
    expect(r.data.cost.by).toBe(C);
    expect((await costs(p, null, key, rid)).data.me).toBe(C);
    // Olga pays Chloe back: both are even.
    const pay = await add(p, olga, { kind: 'pay', amount: 450, currency: 'EUR', paidBy: O, split: [{ p: C, w: 450 }] });
    expect(pay.status).toBe(201);
    const l = await costs(p, olga);
    expect(l.data.settle).toEqual([]);
    expect(l.data.balances.EUR[C]).toBe(0);
    // Without a key: nobody, so no adding.
    expect((await add(p, null, { title: 'X', amount: 1, currency: 'EUR', paidBy: C, split: [{ p: C }] })).data.code).toBe('cost_who');
  });

  it('validates the amount, currency, people and exact totals', async () => {
    const { olga, p, O, B } = await trip();
    const base = { title: 'Taxi', amount: 1000, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: B }] };
    expect((await add(p, olga, { ...base, amount: 0 })).status).toBe(400);
    expect((await add(p, olga, { ...base, currency: 'euro' })).status).toBe(400);
    expect((await add(p, olga, { ...base, paidBy: 'nobody123' })).status).toBe(400);
    expect((await add(p, olga, { ...base, split: [{ p: 'nobody123' }] })).status).toBe(404);
    expect((await add(p, olga, { ...base, split: [{ p: O }, { p: O }] })).status).toBe(400);
    expect((await add(p, olga, { ...base, mode: 'exact', split: [{ p: O, w: 100 }, { p: B, w: 100 }] })).status).toBe(400);
    expect((await add(p, olga, { ...base, title: '' })).status).toBe(400);
    expect((await add(p, olga, { ...base, mode: 'exact', split: [{ p: O, w: 400 }, { p: B, w: 600 }] })).status).toBe(201);
  });

  it('lets people change only the costs they entered or paid; organisers change any', async () => {
    const { olga, ben, p, O, B, C } = await trip();
    const mine = await add(p, ben, { title: 'Fuel', amount: 6000, currency: 'EUR', paidBy: B, split: [{ p: O }, { p: B }, { p: C }] });
    const hers = await add(p, olga, { title: 'Tickets', amount: 3000, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: B }] });
    const put = (id, as, body) => api(`/api/polls/${p.id}/costs/${id}`, { method: 'PUT', as, body });
    expect((await put(mine.data.cost.id, ben, { title: 'Fuel', amount: 6600, currency: 'EUR', paidBy: B, split: [{ p: B }, { p: C }] })).status).toBe(200);
    expect((await put(hers.data.cost.id, ben, { title: 'Tickets', amount: 1, currency: 'EUR', paidBy: O, split: [{ p: O }] })).status).toBe(403);
    expect((await api(`/api/polls/${p.id}/costs/${hers.data.cost.id}`, { method: 'DELETE', as: ben })).status).toBe(403);
    expect((await api(`/api/polls/${p.id}/costs/${mine.data.cost.id}`, { method: 'DELETE', as: olga })).status).toBe(200);
    expect(await count('SELECT COUNT(*) AS n FROM expenses WHERE poll_id = ?', p.id)).toBe(1);
  });

  it('shows only my own costs when the poll hides answers, and only organisers add', async () => {
    const { olga, ben, p, O, B, C } = await trip({ hideResults: true });
    await api(`/api/polls/${p.id}`, { method: 'PATCH', as: olga, body: { hideResults: true } });
    await add(p, olga, { title: 'Room', amount: 2000, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: B }] });
    await add(p, olga, { title: 'Snacks', amount: 900, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: C }] });
    const l = await costs(p, ben);
    expect(l.data.costs.map((c) => c.title)).toEqual(['Room']);
    expect(l.data.people.map((x) => x.name).sort()).toEqual(['Ben', 'Olga']);
    expect(l.data.can).toBe(false);
    expect((await add(p, ben, { title: 'X', amount: 1, currency: 'EUR', paidBy: B, split: [{ p: B }] })).status).toBe(403);
  });

  it('moves costs over when two people are merged, and drops them with the poll', async () => {
    const { olga, p, O, B, C } = await trip();
    await add(p, olga, { title: 'Bread', amount: 300, currency: 'EUR', paidBy: C, split: [{ p: B }, { p: C }] });
    expect((await api(`/api/polls/${p.id}/participants/${C}/merge`, { method: 'POST', as: olga, body: { into: B } })).status).toBe(200);
    const row = await env.DB.prepare('SELECT paid_by, split FROM expenses WHERE poll_id = ?').bind(p.id).first();
    expect(row.paid_by).toBe(B);
    expect(JSON.parse(row.split)).toEqual([{ p: B }, { p: B }]);
    expect((await api(`/api/polls/${p.id}`, { method: 'DELETE', as: olga })).status).toBe(200);
    expect(await count('SELECT COUNT(*) AS n FROM expenses WHERE poll_id = ?', p.id)).toBe(0);
    void O;
  });

  it('deletes a guest’s costs when they delete their data in the poll', async () => {
    const { olga, p, key, rid, O, C } = await trip();
    await add(p, null, { rid, title: 'Wine', amount: 1200, currency: 'EUR', paidBy: C, split: [{ p: O }, { p: C }] }, key);
    await add(p, olga, { title: 'Cheese', amount: 800, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: C }] });
    expect((await api(`/api/polls/${p.id}/me?rid=${rid}`, { method: 'DELETE', headers: key })).status).toBe(200);
    expect((await env.DB.prepare('SELECT title FROM expenses WHERE poll_id = ?').bind(p.id).all()).results.map((r) => r.title)).toEqual(['Cheese']);
  });
});

describe('shared kitty', () => {
  it('keeps the kitty as one more party: leftover goes back, overspend is topped up', () => {
    const inn = (p, a) => ({ kind: 'in', amount: a, currency: 'EUR', paid_by: p, mode: 'exact', split: [{ p: 'kitty', w: a }] });
    const fromKitty = (a) => ({ kind: 'cost', amount: a, currency: 'EUR', paid_by: 'kitty', mode: 'equal', split: [{ p: 'A' }, { p: 'B' }, { p: 'C' }] });
    // Everyone puts in 100, the kitty pays 240: 60 left, 20 back to each.
    const c = [inn('A', 10000), inn('B', 10000), inn('C', 10000), fromKitty(24000)];
    const b = balancesOf(c);
    expect(b.EUR.kitty).toBe(-6000);
    const s = settleUp(b);
    expect(s).toEqual(expect.arrayContaining([{ from: 'kitty', to: 'A', amount: 2000, currency: 'EUR' }]));
    expect(s.every((x) => x.from === 'kitty')).toBe(true);
    const pays = (list) => list.map((x) => ({ kind: 'pay', amount: x.amount, currency: x.currency, paid_by: x.from, mode: 'exact', split: [{ p: x.to, w: x.amount }] }));
    for (const v of Object.values(balancesOf([...c, ...pays(s)]).EUR)) expect(v).toBe(0);
    // Overspent by 30: everyone tops up 10.
    const o = [inn('A', 10000), inn('B', 10000), inn('C', 10000), fromKitty(33000)];
    const so = settleUp(balancesOf(o));
    expect(so.every((x) => x.to === 'kitty' && x.amount === 1000)).toBe(true);
    for (const v of Object.values(balancesOf([...o, ...pays(so)]).EUR)) expect(v).toBe(0);
  });

  it('puts money in for several people at once, pays a cost from the kitty and shares out the rest', async () => {
    const { olga, p, O, B, C } = await trip();
    const r = await add(p, olga, { kind: 'in', amount: 3000, currency: 'EUR', each: [O, B, C] });
    expect(r.status).toBe(201);
    expect(r.data.n).toBe(3);
    expect(r.data.cost).toMatchObject({ kind: 'in', title: '', split: [{ p: 'kitty', w: 3000 }] });
    expect((await add(p, olga, { title: 'Food', amount: 6000, currency: 'EUR', paidBy: 'kitty', split: [{ p: O }, { p: B }, { p: C }] })).status).toBe(201);
    let l = await costs(p, olga);
    expect(l.data.balances.EUR).toEqual({ kitty: -3000, [O]: 1000, [B]: 1000, [C]: 1000 });
    expect(l.data.settle.every((s) => s.from === 'kitty' && s.amount === 1000)).toBe(true);
    // Only costs count for the tab badge.
    expect((await api(`/api/polls/${p.id}`, { as: olga })).data.costs).toEqual({ n: 1, last: null }); // last: only costs others added
    for (const s of l.data.settle) expect((await add(p, olga, { kind: 'pay', amount: s.amount, currency: 'EUR', paidBy: s.from, split: [{ p: s.to, w: s.amount }] })).status).toBe(201);
    l = await costs(p, olga);
    expect(l.data.settle).toEqual([]);
  });

  it('keeps the kitty in its place and lets non-organisers put in only for themselves', async () => {
    const { olga, ben, p, key, rid, O, B, C } = await trip();
    expect((await add(p, olga, { title: 'X', amount: 100, currency: 'EUR', paidBy: O, split: [{ p: 'kitty' }, { p: O }] })).status).toBe(400);
    expect((await add(p, olga, { kind: 'in', amount: 100, currency: 'EUR', paidBy: 'kitty' })).status).toBe(400);
    expect((await add(p, olga, { kind: 'pay', amount: 100, currency: 'EUR', paidBy: 'kitty', split: [{ p: 'kitty', w: 100 }] })).status).toBe(400);
    expect((await add(p, olga, { kind: 'in', amount: 100, currency: 'EUR', each: [O, O] })).status).toBe(400);
    expect((await add(p, ben, { kind: 'in', amount: 100, currency: 'EUR', paidBy: O })).status).toBe(403);
    expect((await add(p, ben, { kind: 'in', amount: 100, currency: 'EUR', each: [B, C] })).status).toBe(403);
    expect((await add(p, ben, { kind: 'in', amount: 100, currency: 'EUR', paidBy: B })).status).toBe(201);
    expect((await add(p, null, { rid, kind: 'in', amount: 100, currency: 'EUR', paidBy: C }, key)).status).toBe(201);
    // Ben records the kitty paying him back; he can't record it paying Olga.
    expect((await add(p, ben, { kind: 'pay', amount: 50, currency: 'EUR', paidBy: 'kitty', split: [{ p: B, w: 50 }] })).status).toBe(201);
    expect((await add(p, ben, { kind: 'pay', amount: 50, currency: 'EUR', paidBy: 'kitty', split: [{ p: O, w: 50 }] })).status).toBe(403);
  });

  it('takes a cost a person paid from the kitty first, the rest via settle up', () => {
    const inn = (p) => ({ kind: 'in', amount: 10000, currency: 'EUR', paid_by: p, mode: 'exact', split: [{ p: 'kitty', w: 10000 }] });
    const all = [{ p: 'A' }, { p: 'B' }, { p: 'C' }];
    // 100 each in, 200 spent from the kitty, then Anna pays 120: the kitty gives her its last 100, Ben and Chloe owe her the rest.
    const c = [inn('A'), inn('B'), inn('C'), { kind: 'cost', amount: 20000, currency: 'EUR', paid_by: 'kitty', mode: 'equal', split: all },
      { kind: 'cost', amount: 12000, currency: 'EUR', paid_by: 'A', mode: 'equal', split: [...all, { p: 'kitty', c: 10000 }] }];
    expect(coverOf(c[4])).toBe(10000);
    expect(sharesOf(c[4]).get('kitty')).toBeUndefined();
    const b = balancesOf(c);
    expect(b.EUR.kitty).toBe(0);
    expect(settleUp(b)).toEqual([{ from: 'B', to: 'A', amount: 667, currency: 'EUR' }, { from: 'C', to: 'A', amount: 666, currency: 'EUR' }]);
  });

  it('stores the kitty cover on a cost and checks it', async () => {
    const { olga, p, O, B, C } = await trip();
    await add(p, olga, { kind: 'in', amount: 3000, currency: 'EUR', each: [O, B, C] });
    const base = { title: 'Dinner', amount: 6000, currency: 'EUR', paidBy: O };
    const r = await add(p, olga, { ...base, split: [{ p: O }, { p: B }, { p: C }, { p: 'kitty', c: 6000 }] });
    expect(r.status).toBe(201);
    expect(r.data.cost.split).toContainEqual({ p: 'kitty', c: 6000 });
    const l = await costs(p, olga);
    expect(l.data.balances.EUR).toEqual({ kitty: -3000, [O]: 1000, [B]: 1000, [C]: 1000 });
    expect((await add(p, olga, { ...base, split: [{ p: O }, { p: 'kitty', c: 6001 }] })).status).toBe(400);
    expect((await add(p, olga, { ...base, split: [{ p: 'kitty', c: 100 }] })).status).toBe(400);
    expect((await add(p, olga, { ...base, paidBy: 'kitty', split: [{ p: O }, { p: 'kitty', c: 100 }] })).status).toBe(400);
    expect((await add(p, olga, { ...base, mode: 'exact', split: [{ p: O, w: 3000 }, { p: B, w: 3000 }, { p: 'kitty', c: 6000 }] })).status).toBe(201);
  });

  it('shows the kitty’s balance to everyone when the poll hides answers', async () => {
    const { olga, ben, p, O, B } = await trip();
    await api(`/api/polls/${p.id}`, { method: 'PATCH', as: olga, body: { hideResults: true } });
    await add(p, olga, { kind: 'in', amount: 5000, currency: 'EUR', paidBy: O });
    const l = await costs(p, ben);
    expect(l.data.balances.EUR).toEqual({ kitty: -5000 });
    expect(l.data.costs).toEqual([]);
    void B;
  });
});

describe('costs and your data', () => {
  it('exports my costs and deletes them with my account; keep-anonymously leaves them', async () => {
    for (const keep of [false, true]) {
      const { olga, ben, p, O, B } = await trip();
      await add(p, ben, { title: 'Fuel', amount: 2000, currency: 'EUR', paidBy: B, split: [{ p: O }, { p: B }] });
      await add(p, olga, { title: 'Tolls', amount: 1000, currency: 'EUR', paidBy: O, split: [{ p: O }, { p: B }] });
      const ex = await api('/api/me/export', { as: ben });
      expect(ex.data.expenses.map((r) => r.title).sort()).toEqual(['Fuel', 'Tolls']);
      await api('/api/me/delete', { method: 'POST', as: ben, body: {} });
      const code = await setCode('delete:' + ben.id);
      expect((await api('/api/me/delete/verify', { method: 'POST', as: ben, body: { code, keep } })).status).toBe(200);
      const left = (await env.DB.prepare('SELECT title FROM expenses WHERE poll_id = ? ORDER BY title').bind(p.id).all()).results.map((r) => r.title);
      expect(left).toEqual(keep ? ['Fuel', 'Tolls'] : ['Tolls']);
    }
  });
});
