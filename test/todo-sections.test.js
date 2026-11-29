// To-do sections: items of a to-do list can sit under a named section (docs/features/todos.md).
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

const TODO = { type: 'signup', label: 'Who brings what?', options: [
  { label: 'Burgers', slots: 2, section: 'Food' }, { label: 'Salad', section: 'Food' }, { label: 'Beer', section: 'Drinks' }, { label: 'Speaker' }] };
const secOf = (q) => q.options.map((o) => [o.label, o.section]);
const WANT = [['Burgers', 'Food'], ['Salad', 'Food'], ['Beer', 'Drinks'], ['Speaker', undefined]];

describe('to-do sections', () => {
  it('saves sections on items and rejects a section over 60 characters', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [TODO] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(secOf(g.data.instance.questions.find((q) => q.type === 'signup'))).toEqual(WANT);
    const long = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...TODO, options: [{ label: 'A', section: 'x'.repeat(61) }] }] } });
    expect(long.status).toBe(400);
    const bad = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ ...TODO, options: [{ label: 'A', section: 5 }] }] } });
    expect(bad.status).toBe(400);
  });

  it('keeps sections in meeting templates, their copies and presets', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [TODO], meetApply: true });
    const g0 = await api(`/api/polls/${p.id}`, { as: owner });
    expect(secOf(g0.data.poll.meetQuestions[0])).toEqual(WANT);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20 }] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const copy = g.data.instance.questions.find((q) => q.type === 'signup');
    expect(secOf(copy)).toEqual(WANT);
    // Moving an item to another section in the template moves it in the unedited copy too (the signature counts sections).
    const moved = TODO.options.map((o) => (o.label === 'Speaker' ? { ...o, section: 'Setup' } : o));
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner,
      body: { meetQuestions: [{ ...TODO, id: g.data.poll.meetQuestions[0].id, options: moved }] } })).status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`, { as: owner });
    const c2 = g2.data.instance.questions.find((q) => q.type === 'signup');
    expect(c2.id).toBe(copy.id);
    expect(c2.options.find((o) => o.label === 'Speaker').section).toBe('Setup');
    // A preset keeps them as well.
    const pr = await api('/api/me/presets', { method: 'POST', as: owner, body: { name: 'BBQ', data: { scope: 'questions', questions: [TODO] } } });
    expect(pr.status).toBeLessThan(300);
    const list = await api('/api/me/presets', { as: owner });
    const saved = list.data.presets.find((x) => x.name === 'BBQ');
    expect(secOf(saved.data.questions[0])).toEqual(WANT);
  });

  it('copies sections into a new round from every-round templates', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { kind: 'series', unit: 'week', every: 1, firstStart: day(1), roundQuestions: [TODO] });
    const n = await api(`/api/polls/${p.id}/instances`, { method: 'POST', as: owner });
    expect(n.status).toBeLessThan(300);
    const g = await api(`/api/polls/${p.id}?i=${n.data.instance?.id || n.data.id}`, { as: owner });
    expect(secOf(g.data.instance.questions.find((q) => q.type === 'signup'))).toEqual(WANT);
  });
});
