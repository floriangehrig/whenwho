// Anonymous questions: answers are shown, never who gave which (docs/features/questions.md, "Anonymous questions").
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

const RATE = { type: 'rating', label: 'How was it?', anon: true, rating: { max: 5 } };
const TEXT = { type: 'long', label: 'What should we change?', anon: true };

async function setup(qs = [RATE, TEXT], poll = {}) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner, poll);
  const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
  const r = await api(base, { method: 'PATCH', as: owner, body: { questions: qs } });
  expect(r.status).toBe(200);
  const g = await api(`/api/polls/${p.id}`, { as: owner });
  const byLabel = (l) => g.data.instance.questions.find((q) => q.label === l);
  const answer = (name, a) => api(`${base}/form`, { method: 'PUT', body: { name, extra: { a } } });
  return { owner, p, base, byLabel, answer };
}
const valuesIn = (rows, qid) => (rows || []).map((r) => (r.extra || {})[qid]).filter((v) => v !== undefined);

describe('anonymous questions', () => {
  it('saves anon on questions and drops it on to-do lists', async () => {
    const { byLabel, owner, base } = await setup([RATE, { type: 'signup', label: 'Bring', anon: true, options: [{ label: 'Bread' }] }]);
    expect(byLabel('How was it?').anon).toBe(true);
    expect(byLabel('Bring').anon).toBeUndefined();
    expect(owner && base).toBeTruthy();
  });

  it('sends anonymous answers without names, shuffled, from 3 answers', async () => {
    const { owner, p, byLabel, answer } = await setup();
    const rq = byLabel('How was it?'), tq = byLabel('What should we change?');
    for (const [n, v, txt] of [['Ana', 5, 'Louder'], ['Ben', 3, 'Earlier']]) expect((await answer(n, { [rq.id]: v, [tq.id]: txt })).status).toBe(200);
    // Two answers: only the count.
    let g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(valuesIn(g.data.form.rows, rq.id)).toEqual([]);
    expect(g.data.form.anon?.[rq.id]).toBeUndefined();
    expect(g.data.form.anonN[rq.id]).toBe(2);
    expect((await answer('Cleo', { [rq.id]: 4, [tq.id]: 'Nothing' })).status).toBe(200);
    for (const as of [owner, null]) {
      g = await api(`/api/polls/${p.id}`, { as });
      expect(valuesIn(g.data.form.rows, rq.id)).toEqual([]);
      expect(valuesIn(g.data.form.rows, tq.id)).toEqual([]);
      expect([...g.data.form.anon[rq.id]].sort()).toEqual([3, 4, 5]);
      expect([...g.data.form.anon[tq.id]].sort()).toEqual(['Earlier', 'Louder', 'Nothing']);
    }
  });

  it('keeps a question anonymous once someone answered', async () => {
    const { owner, p, base, byLabel, answer } = await setup([RATE]);
    const rq = byLabel('How was it?');
    // No answers yet: can be turned off and on again.
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...rq, anon: false }] } })).status).toBe(200);
    let g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(g.data.instance.questions[0].anon).toBeUndefined();
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...rq, anon: true }] } })).status).toBe(200);
    expect((await answer('Ana', { [rq.id]: 4 })).status).toBe(200);
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...rq, anon: false }] } })).status).toBe(200);
    g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(g.data.instance.questions[0].anon).toBe(true);
  });

  it('shows owner-only anonymous answers to organisers only, still without names', async () => {
    const { owner, p, byLabel, answer } = await setup([{ ...RATE, vis: 'owner' }]);
    const rq = byLabel('How was it?');
    for (const [n, v] of [['Ana', 5], ['Ben', 3], ['Cleo', 4]]) await answer(n, { [rq.id]: v });
    const guest = await api(`/api/polls/${p.id}`);
    expect(guest.data.form.anon?.[rq.id]).toBeUndefined();
    expect(valuesIn(guest.data.form.rows, rq.id)).toEqual([]);
    const own = await api(`/api/polls/${p.id}`, { as: owner });
    expect([...own.data.form.anon[rq.id]].sort()).toEqual([3, 4, 5]);
    expect(valuesIn(own.data.form.rows, rq.id)).toEqual([]);
  });

  it('keeps names out of meeting descriptions and the owner\'s data export', async () => {
    const { owner, p, base, byLabel, answer } = await setup();
    const tq = byLabel('What should we change?');
    for (const [n, txt] of [['Ana', 'Louder'], ['Ben', 'Earlier'], ['Cleo', 'Nothing']]) await answer(n, { [tq.id]: txt });
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20, inc: { qs: [{ id: tq.id, each: true }] } }] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const text = g.data.instance.meetings[0].answersText;
    expect(text).toContain('Louder');
    expect(text).not.toContain('Ana');
    const ex = await api('/api/me/export', { as: owner });
    const raw = JSON.stringify(ex.data.form_answers);
    expect(raw).not.toContain('Louder');
  });
});
