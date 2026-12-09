// To-do amounts: an item can say how many are needed, in total or per person (docs/features/todos.md → Amounts).
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

const TODO = { type: 'signup', label: 'Who brings what?', options: [
  { label: 'Beer', amt: 2, unit: 'bottles', per: true }, { label: 'Rolls', amt: 20, slots: 2 }, { label: 'Socks', each: true, amt: 3, unit: 'pairs', per: true }, { label: 'Speaker' }] };
const amtOf = (q) => q.options.map((o) => [o.label, o.amt, o.unit, o.per]);
const WANT = [['Beer', 2, 'bottles', true], ['Rolls', 20, undefined, undefined], ['Socks', 3, 'pairs', undefined], ['Speaker', undefined, undefined, undefined]];

describe('to-do amounts', () => {
  it('saves amounts, drops per person on Everyone items, rejects bad amounts and sends the people count', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [TODO] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const q = g.data.instance.questions.find((x) => x.type === 'signup');
    expect(amtOf(q)).toEqual(WANT);
    // per person needs the number of people in the list
    expect(typeof g.data.form.crowd[q.id]).toBe('number');
    for (const bad of [{ amt: 0 }, { amt: 1000 }, { amt: 2, unit: 'x'.repeat(21) }]) {
      const r = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...TODO, options: [{ label: 'A', ...bad }] }] } });
      expect(r.status).toBe(400);
    }
    // a unit or per person without an amount is dropped
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...TODO, options: [{ label: 'A', unit: 'kg', per: true }] }] } })).status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`, { as: owner });
    expect(amtOf(g2.data.instance.questions.find((x) => x.type === 'signup'))).toEqual([['A', undefined, undefined, undefined]]);
  });

  it('keeps amounts in meeting templates, their copies and presets', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [TODO], meetApply: true });
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20 }] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(amtOf(g.data.poll.meetQuestions[0])).toEqual(WANT);
    const copy = g.data.instance.questions.find((q) => q.type === 'signup');
    expect(amtOf(copy)).toEqual(WANT);
    // Changing an amount in the template changes it in the unedited copy too (the signature counts amounts).
    const more = TODO.options.map((o) => (o.label === 'Beer' ? { ...o, amt: 3 } : o));
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner,
      body: { meetQuestions: [{ ...TODO, id: g.data.poll.meetQuestions[0].id, options: more }] } })).status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`, { as: owner });
    const c2 = g2.data.instance.questions.find((q) => q.type === 'signup');
    expect(c2.id).toBe(copy.id);
    expect(c2.options.find((o) => o.label === 'Beer').amt).toBe(3);
    const pr = await api('/api/me/presets', { method: 'POST', as: owner, body: { name: 'BBQ amounts', data: { scope: 'questions', questions: [TODO] } } });
    expect(pr.status).toBeLessThan(300);
    const saved = (await api('/api/me/presets', { as: owner })).data.presets.find((x) => x.name === 'BBQ amounts');
    expect(amtOf(saved.data.questions[0])).toEqual(WANT);
  });
});
