// To-dos: sign-up lists (docs/features/todos.md).
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, answerAsGuest, api, makePoll, signIn } from './helpers.js';

const ITEMS = [{ label: 'Potato salad', slots: 1 }, { label: 'Drinks', slots: 2 }, { label: 'Bread' }];

async function setup({ items = ITEMS, extra = {}, poll = {} } = {}) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner, poll);
  const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
  const r = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ type: 'signup', label: 'Who brings what?', options: items, ...extra }] } });
  expect(r.status).toBe(200);
  const g = await api(`/api/polls/${p.id}`, { as: owner });
  const q = g.data.instance.questions.find((x) => x.type === 'signup');
  const oid = (label) => q.options.find((o) => o.label === label).id;
  const task = (body, opts = {}) => api(`${base}/tasks`, { method: 'POST', body: { qid: q.id, ...body }, ...opts });
  return { owner, p, base, q, oid, task };
}
// A guest's first claim creates their row; later calls send its key back like the page does.
const guestHeaders = (r) => ({ headers: { 'x-form-key': r.data.editKey } });

describe('to-dos', () => {
  it('saves a to-do list with slots and rejects bad slots', async () => {
    const { owner, p, base, q } = await setup();
    expect(q.options.map((o) => o.slots)).toEqual([1, 2, undefined]);
    expect(q.add).toBe(true);
    for (const slots of [0, 100]) {
      const r = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ type: 'signup', label: 'X', options: [{ label: 'A', slots }] }] } });
      expect(r.status).toBe(400);
    }
    expect(p.id).toBeTruthy();
  });

  it('lets a guest claim an item and stops a second claim on a full item', async () => {
    const { p, oid, task } = await setup();
    const a = await task({ act: 'claim', oid: oid('Potato salad'), name: 'Ana' });
    expect(a.status).toBe(200);
    expect(a.data.editKey).toBeTruthy();
    expect(a.data.taken[oid('Potato salad')]).toBe(1);
    const g = await api(`/api/polls/${p.id}`);
    expect(g.data.form.taken[Object.keys(g.data.form.taken)[0]][oid('Potato salad')]).toBe(1);
    const b = await task({ act: 'claim', oid: oid('Potato salad'), name: 'Ben' });
    expect(b.status).toBe(409);
    // Unlimited items take everyone.
    expect((await task({ act: 'claim', oid: oid('Bread'), name: 'Ben' })).status).toBe(200);
  });

  it('lets a guest add their own item, which goes away with their answers', async () => {
    const { p, base, task } = await setup();
    const r = await task({ act: 'add', label: 'Napkins', slots: 1, name: 'Ana' });
    expect(r.status).toBe(200);
    const own = r.data.extra.add[Object.keys(r.data.extra.add)[0]][0];
    expect(own).toMatchObject({ label: 'Napkins', slots: 1 });
    expect(Object.values(r.data.extra.a)[0]).toContain(own.id);
    expect((await task({ act: 'add', label: 'napkins', name: 'Ben' })).status).toBe(409);
    const g = await api(`/api/polls/${p.id}`);
    expect(Object.values(g.data.form.added)[0].map((o) => o.label)).toContain('Napkins');
    const del = await api(`${base}/form?fid=${r.data.id}`, { method: 'DELETE', ...guestHeaders(r) });
    expect(del.status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`);
    expect(Object.values(g2.data.form.added || {}).flat()).toEqual([]);
  });

  it('lets organisers assign; the assignee can tick it done but not drop it', async () => {
    const { owner, p, oid, task } = await setup();
    const mia = await signIn(undefined, 'Mia');
    await answerAs(mia, p, allDays(p));
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const pid = (people.data.participants || people.data).find((x) => x.name === 'Mia').id;
    const stranger = await signIn(undefined, 'Stranger');
    expect((await task({ act: 'assign', oid: oid('Drinks'), pid }, { as: stranger })).status).toBe(403);
    const r = await task({ act: 'assign', oid: oid('Drinks'), pid }, { as: owner });
    expect(r.status).toBe(200);
    expect(r.data.taken[oid('Drinks')]).toBe(1);
    expect((await task({ act: 'drop', oid: oid('Drinks') }, { as: mia })).status).toBe(403);
    const d = await task({ act: 'done', oid: oid('Drinks') }, { as: mia });
    expect(d.status).toBe(200);
    expect(Object.values(d.data.extra.done)[0]).toEqual([oid('Drinks')]);
    // The assignee's account gets a task_assigned event, only for them.
    const ev = await env.DB.prepare("SELECT tagged, ref FROM poll_events WHERE poll_id = ? AND kind = 'task_assigned'").bind(p.id).first();
    expect(ev.tagged).toBe(mia.id);
    expect(JSON.parse(ev.ref).t).toBe('Drinks');
    // The organiser can take it back.
    expect((await task({ act: 'unassign', oid: oid('Drinks'), pid }, { as: owner })).status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    expect(Object.values(g.data.form.taken)[0][oid('Drinks')]).toBeUndefined();
  });

  it('keeps to-do answers when the questions form is saved', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    await api(base, { method: 'PATCH', as: owner, body: { questions: [
      { type: 'signup', label: 'Who brings what?', options: ITEMS }, { type: 'short', label: 'Diet?' }] } });
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const [q, qd] = g.data.instance.questions;
    const ana = await signIn(undefined, 'Ana');
    await api(`${base}/tasks`, { method: 'POST', as: ana, body: { qid: q.id, act: 'claim', oid: q.options[1].id } });
    await api(`${base}/tasks`, { method: 'POST', as: ana, body: { qid: q.id, act: 'done', oid: q.options[1].id } });
    const put = await api(`${base}/form`, { method: 'PUT', as: ana, body: { extra: { a: { [q.id]: [q.options[0].id], [qd.id]: 'Vegan' }, by: { [q.id]: [q.options[0].id] }, done: {} } } });
    expect(put.status).toBe(200);
    expect(put.data.extra.a[q.id]).toEqual([q.options[1].id]);
    expect(put.data.extra.a[qd.id]).toBe('Vegan');
    expect(put.data.extra.done[q.id]).toEqual([q.options[1].id]);
    expect(put.data.extra.by).toBeUndefined();
  });

  it('allows done after the round closes, but no new claims', async () => {
    const { owner, base, oid, task } = await setup();
    const ana = await signIn(undefined, 'Ana');
    expect((await task({ act: 'claim', oid: oid('Bread') }, { as: ana })).status).toBe(200);
    expect((await api(base, { method: 'PATCH', as: owner, body: { status: 'closed' } })).status).toBe(200);
    expect((await task({ act: 'done', oid: oid('Bread') }, { as: ana })).status).toBe(200);
    expect((await task({ act: 'claim', oid: oid('Drinks') }, { as: ana })).status).toBe(409);
  });

  it('lists my open to-dos on the home To do card until they are done', async () => {
    const { p, oid, task } = await setup();
    const ana = await signIn(undefined, 'Ana');
    await answerAs(ana, p, allDays(p));
    await task({ act: 'claim', oid: oid('Bread') }, { as: ana });
    await task({ act: 'claim', oid: oid('Drinks') }, { as: ana });
    let todo = await api('/api/me/todo', { as: ana });
    expect(todo.data.items.find((x) => x.kind === 'tasks')).toMatchObject({ poll: p.id, n: 2 });
    // Taking a to-do is optional: an untouched list isn't an open question.
    expect(todo.data.items.find((x) => x.kind === 'questions')).toBeUndefined();
    await task({ act: 'done', oid: oid('Bread') }, { as: ana });
    await task({ act: 'done', oid: oid('Drinks') }, { as: ana });
    todo = await api('/api/me/todo', { as: ana });
    expect(todo.data.items.find((x) => x.kind === 'tasks')).toBeUndefined();
  });

  it('sends counts but no names when results are hidden', async () => {
    const { p, oid, task } = await setup({ poll: { hideResults: true } });
    await answerAsGuest(p, 'Zoe', allDays(p));
    await task({ act: 'claim', oid: oid('Drinks'), name: 'Ana' });
    const g = await api(`/api/polls/${p.id}`);
    expect(Object.values(g.data.form.taken)[0][oid('Drinks')]).toBe(1);
    expect(g.data.form.rows).toBeUndefined();
  });

  it('lets only the adder or an organiser remove an own item', async () => {
    const { owner, task } = await setup();
    const ana = await signIn(undefined, 'Ana'), ben = await signIn(undefined, 'Ben');
    const r = await task({ act: 'add', label: 'Ice' }, { as: ana });
    const own = Object.values(r.data.extra.add)[0][0];
    await task({ act: 'claim', oid: own.id }, { as: ben });
    expect((await task({ act: 'remove', oid: own.id }, { as: ben })).status).toBe(403);
    const rm = await task({ act: 'remove', oid: own.id }, { as: owner });
    expect(rm.status).toBe(200);
    expect(rm.data.taken[own.id]).toBeUndefined();
  });
});
