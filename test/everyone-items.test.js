// Everyone items in to-do lists (packing lists): each person ticks the item for their own bag (docs/features/todos.md).
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, api, day, makePoll, signIn } from './helpers.js';

const LIST = { type: 'signup', label: 'Packing list', options: [
  { label: 'Rain jacket', each: true, slots: 3, section: 'Clothes' }, { label: 'First-aid kit', slots: 1, section: 'Shared gear' }] };

async function setup(poll = {}) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner, poll);
  const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
  const r = await api(base, { method: 'PATCH', as: owner, body: { questions: [LIST] } });
  expect(r.status).toBe(200);
  const g = await api(`/api/polls/${p.id}`, { as: owner });
  const q = g.data.instance.questions.find((x) => x.type === 'signup');
  const oid = (l) => q.options.find((o) => o.label === l).id;
  const task = (body, opts = {}) => api(`${base}/tasks`, { method: 'POST', body: { qid: q.id, ...body }, ...opts });
  return { owner, p, base, q, oid, task };
}

describe('everyone items', () => {
  it('saves each items without slots; people can\'t add their own each items', async () => {
    const { q, task } = await setup();
    expect(q.options[0]).toMatchObject({ label: 'Rain jacket', each: true, section: 'Clothes' });
    expect(q.options[0].slots).toBeUndefined();
    expect(q.options[1].each).toBeUndefined();
    const r = await task({ act: 'add', label: 'Torch', each: true, name: 'Ana' });
    expect(r.status).toBe(200);
    expect(Object.values(r.data.extra.add)[0][0].each).toBeUndefined();
  });

  it('ticks an each item packed without taking it first, and unticks it', async () => {
    const { p, q, oid, task } = await setup();
    const ana = await signIn(undefined, 'Ana');
    const r = await task({ act: 'done', oid: oid('Rain jacket') }, { as: ana });
    expect(r.status).toBe(200);
    expect(r.data.extra.a[q.id]).toEqual([oid('Rain jacket')]);
    expect(r.data.extra.done[q.id]).toEqual([oid('Rain jacket')]);
    let g = await api(`/api/polls/${p.id}`, { as: ana });
    expect(g.data.form.taken[q.id][oid('Rain jacket')]).toBe(1);
    const u = await task({ act: 'undone', oid: oid('Rain jacket') }, { as: ana });
    expect(u.status).toBe(200);
    expect(u.data.extra.a?.[q.id]).toBeUndefined();
    expect(u.data.extra.done?.[q.id]).toBeUndefined();
    g = await api(`/api/polls/${p.id}`, { as: ana });
    expect(g.data.form.taken[q.id][oid('Rain jacket')]).toBeUndefined();
    // A guest ticks one as their first answer: that makes their row.
    const gst = await task({ act: 'done', oid: oid('Rain jacket'), name: 'Gus' });
    expect(gst.status).toBe(200);
    expect(gst.data.editKey).toBeTruthy();
  });

  it('refuses taking, dropping and assigning an each item, and counts who may answer', async () => {
    const { owner, p, q, oid, task } = await setup();
    const ana = await signIn(undefined, 'Ana');
    await answerAs(ana, p, allDays(p));
    expect((await task({ act: 'claim', oid: oid('Rain jacket') }, { as: ana })).status).toBe(400);
    expect((await task({ act: 'drop', oid: oid('Rain jacket') }, { as: ana })).status).toBe(400);
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const pid = (people.data.participants || people.data).find((x) => x.name === 'Ana').id;
    expect((await task({ act: 'assign', oid: oid('Rain jacket'), pid }, { as: owner })).status).toBe(400);
    const g = await api(`/api/polls/${p.id}`, { as: ana });
    expect(g.data.form.crowd[q.id]).toBeGreaterThanOrEqual(1);
  });

  it('leaves each items out of the To do card', async () => {
    const { p, oid, task } = await setup();
    const ana = await signIn(undefined, 'Ana');
    await answerAs(ana, p, allDays(p));
    await task({ act: 'done', oid: oid('Rain jacket') }, { as: ana });
    await task({ act: 'claim', oid: oid('First-aid kit') }, { as: ana });
    const todo = await api('/api/me/todo', { as: ana });
    expect(todo.data.items.find((x) => x.kind === 'tasks')).toMatchObject({ poll: p.id, n: 1 });
  });

  it('keeps each in meeting templates and their copies', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [LIST], meetApply: true });
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20 }] } })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(g.data.poll.meetQuestions[0].options[0].each).toBe(true);
    const copy = g.data.instance.questions.find((x) => x.type === 'signup');
    expect(copy.options.find((o) => o.label === 'Rain jacket').each).toBe(true);
  });
});
