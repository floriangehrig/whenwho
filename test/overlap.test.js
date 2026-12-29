// My answers in other polls, changed from the poll I'm answering (PATCH /api/me/poll-busy, src/overlap.js).
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { lowerDay } from '../src/overlap.js';
import { api, answerAs, day, signIn } from './helpers.js';

const H = [18, 19, 20, 21, 22, 23];
const make = async (as, data = {}) => (await api('/api/polls', { method: 'POST', as, body: { title: 'Volleyball', kind: 'single', answerMode: 'both', hourStart: 18, hourEnd: 24, startDate: day(3), endDate: day(6), ...data } })).data;
const open = async (as, id) => ({ ...(await api(`/api/polls/${id}`, { as })).data, id });
const patch = (as, changes) => api('/api/me/poll-busy', { method: 'PATCH', as, body: { changes } });
const answer = async (id) => { const r = await env.DB.prepare('SELECT * FROM responses WHERE poll_id = ?').bind(id).first(); return { ...r, entries: JSON.parse(r.entries) }; };

describe('lowerDay', () => {
  it('changes only the given hours, and only available ones', () => {
    expect(lowerDay('y', [20, 21], 'm', H).value).toEqual({ y: [18, 19, 22, 23], m: [20, 21] });
    expect(lowerDay({ y: [19, 20], i: [21], m: [22] }, [20, 21, 22], 'x', H).value).toEqual({ y: [19], m: [22] });
    expect(lowerDay({ y: [19] }, [19], 'x', H)).toEqual({ changed: true, value: null });
    expect(lowerDay('y', H, 'm', H).value).toBe('m');
    expect(lowerDay({ m: [19] }, [19, 20], 'm', H).changed).toBe(false);
    expect(lowerDay(undefined, [19], 'm', H).changed).toBe(false);
  });
  it('a poll for whole days changes the whole day', () => {
    expect(lowerDay('y', [20], 'm', H, true).value).toBe('m');
    expect(lowerDay('i', [20], 'x', H, true).value).toBe(null);
  });
});

describe('PATCH /api/me/poll-busy', () => {
  it('lowers my answer in the other poll and keeps the rest', async () => {
    const me = await signIn(undefined, 'Cleo'), p = await open(me, (await make(me)).id);
    await answerAs(me, p, { [day(3)]: { y: [19, 20, 21] }, [day(4)]: 'y' });
    const list = (await api(`/api/me/poll-busy?from=${day(0)}&to=${day(9)}`, { as: me })).data.items;
    expect(list[0]).toMatchObject({ kind: 'answer', iid: p.instance.id, date: day(3), hours: [19, 20, 21] });
    expect(list[0].days).toBeUndefined();
    const r = await patch(me, [{ poll: p.poll.id, iid: p.instance.id, date: day(3), hours: [20, 21], to: 'm' }, { poll: p.poll.id, iid: p.instance.id, date: day(4), hours: [18], to: 'x' }]);
    expect(r.data).toEqual({ done: [p.poll.id], failed: [] });
    expect((await answer(p.poll.id)).entries).toEqual({ [day(3)]: { y: [19], m: [20, 21] }, [day(4)]: { y: [19, 20, 21, 22, 23], m: [] } });
  });
  it('stays on top of Quick fill rules', async () => {
    const me = await signIn(undefined, 'Cleo'), p = await open(me, (await make(me)).id);
    await answerAs(me, p, { [day(3)]: 'y' });
    const a = await answer(p.poll.id);
    await env.DB.prepare('UPDATE responses SET fill = ? WHERE id = ?').bind(JSON.stringify({ rules: [{ pat: null, hs: 18, he: 24, st: 'y' }], base: {} }), a.id).run();
    await patch(me, [{ poll: p.poll.id, iid: p.instance.id, date: day(3), hours: H, to: 'x' }]);
    const b = await answer(p.poll.id);
    expect(b.entries).toEqual({});
    expect(JSON.parse(b.fill).over).toEqual({ [day(3)]: 'n' });
  });
  it('never touches someone else’s answer, a closed poll fails alone', async () => {
    const me = await signIn(undefined, 'Cleo'), other = await signIn(undefined, 'Sam');
    const theirs = await open(other, (await make(other, { title: 'Secret' })).id), shut = await open(me, (await make(me, { title: 'Shut' })).id), ok = await open(me, (await make(me)).id);
    await answerAs(other, theirs, { [day(3)]: 'y' }); await answerAs(me, shut, { [day(3)]: 'y' }); await answerAs(me, ok, { [day(3)]: 'y' });
    await env.DB.prepare("UPDATE instances SET status = 'closed' WHERE id = ?").bind(shut.instance.id).run();
    const ch = (p) => ({ poll: p.poll.id, iid: p.instance.id, date: day(3), hours: [20], to: 'x' });
    const r = (await patch(me, [ch(theirs), ch(shut), ch(ok)])).data;
    expect(r.done).toEqual([ok.poll.id]);
    expect(r.failed.map((x) => [x.poll, x.title])).toEqual([[theirs.poll.id, ''], [shut.poll.id, 'Shut']]);
    expect((await answer(theirs.poll.id)).entries).toEqual({ [day(3)]: 'y' });
    expect((await answer(shut.poll.id)).entries).toEqual({ [day(3)]: 'y' });
  });
  it('needs an account and valid input', async () => {
    const me = await signIn();
    expect((await patch(null, [{}])).status).toBe(401);
    for (const c of [[], [{}], [{ poll: 'abcdef123456', iid: 'abcdef123456', date: day(3), hours: [20], to: 'y' }]]) expect((await patch(me, c)).status).toBe(400);
  });
});
