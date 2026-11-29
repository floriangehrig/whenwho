// To-do lists as templates: questions for every new meeting and for every round keep their slots (docs/features/todos.md).
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

const TODO = { type: 'signup', label: 'Who brings what?', options: [{ label: 'Drinks', slots: 2 }, { label: 'Bread' }] };
const slotsOf = (q) => q.options.map((o) => [o.label, o.slots]);

describe('to-do templates', () => {
  it('keeps slots in meeting templates and copies them into meetings with Apply on', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [TODO], meetApply: true });
    const g0 = await api(`/api/polls/${p.id}`, { as: owner });
    expect(slotsOf(g0.data.poll.meetQuestions[0])).toEqual([['Drinks', 2], ['Bread', undefined]]);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20 }] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const copy = g.data.instance.questions.find((q) => q.type === 'signup');
    expect(copy.link.to).toBe('meetings');
    expect(slotsOf(copy)).toEqual([['Drinks', 2], ['Bread', undefined]]);
    // Changing the slots in the template updates the unedited copy.
    const r = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner,
      body: { meetQuestions: [{ ...TODO, id: g.data.poll.meetQuestions[0].id, options: [{ label: 'Drinks', slots: 3 }, { label: 'Bread' }] }] } });
    expect(r.status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`, { as: owner });
    const c2 = g2.data.instance.questions.find((q) => q.type === 'signup');
    expect(c2.id).toBe(copy.id);
    expect(slotsOf(c2)).toEqual([['Drinks', 3], ['Bread', undefined]]);
    expect(c2.options[0].id).toBe(copy.options[0].id);
  });

  it('keeps slots in every-round templates and copies them into a new round', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { kind: 'series', unit: 'week', every: 1, firstStart: day(1), roundQuestions: [TODO] });
    const g0 = await api(`/api/polls/${p.id}`, { as: owner });
    expect(slotsOf(g0.data.poll.roundQuestions[0])).toEqual([['Drinks', 2], ['Bread', undefined]]);
    expect(slotsOf(g0.data.instance.questions.find((q) => q.type === 'signup'))).toEqual([['Drinks', 2], ['Bread', undefined]]);
    const n = await api(`/api/polls/${p.id}/instances`, { method: 'POST', as: owner });
    expect(n.status).toBeLessThan(300);
    const g = await api(`/api/polls/${p.id}?i=${n.data.instance?.id || n.data.id}`, { as: owner });
    const copy = (g.data.instance.questions || []).find((q) => q.type === 'signup');
    expect(copy && slotsOf(copy)).toEqual([['Drinks', 2], ['Bread', undefined]]);
  });

  it('rejects bad slots in templates', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    for (const slots of [0, 100]) {
      const r = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [{ ...TODO, options: [{ label: 'A', slots }] }] } });
      expect(r.status).toBe(400);
    }
  });
});
