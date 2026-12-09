// Lists for every meeting: template items given to a person, lists apart from questions, the what-to-bring push (docs/features/todos.md).
import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, api, day, makePoll, signIn } from './helpers.js';

async function band() {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner, { startDate: day(0), endDate: day(4) });
  const leo = await signIn(undefined, 'Leo'), matze = await signIn(undefined, 'Matze');
  await answerAs(leo, p, allDays(p)); await answerAs(matze, p, allDays(p));
  const people = (await api(`/api/polls/${p.id}/participants`, { as: owner })).data.participants;
  const pid = (n) => people.find((x) => x.name === n).id;
  const tpl = (to) => ({ type: 'signup', label: 'Bring', meets: ['Rehearsal'], options: [
    { label: 'Headphones', each: true }, { label: 'Mic', to: [to.leo] }, { label: 'Amp', to: [to.matze] }, { label: 'Snacks' }] });
  const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
  return { owner, p, leo, matze, pid, tpl, base };
}
const listOf = async (p, as) => {
  const g = await api(`/api/polls/${p.id}`, { as });
  return { g: g.data, q: g.data.instance.questions.find((q) => q.type === 'signup') };
};
const mine = (g, q, name) => new Set(((g.form.rows || []).find((r) => r.name === name) || {}).extra?.[q.id] || []);

describe('lists for every meeting', () => {
  it('gives a template item to the person it names in each meeting’s copy, and follows changes', async () => {
    const { owner, p, leo, matze, pid, tpl, base } = await band();
    const t1 = tpl({ leo: pid('Leo'), matze: pid('Matze') });
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [t1] } })).status).toBe(200);
    const saved = (await api(`/api/polls/${p.id}`, { as: owner })).data.poll.meetQuestions[0];
    expect(saved.options.find((o) => o.label === 'Mic')).toMatchObject({ to: [pid('Leo')], slots: 1 });
    expect(saved.options.find((o) => o.label === 'Headphones').to).toBeUndefined();
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 19, end: 22, title: 'Rehearsal' }, { date: day(3), start: 20, end: 23, title: 'Gig' }] } })).status).toBe(200);
    const { q } = await listOf(p, owner);
    expect(q.link.to).toBe('meetings');
    expect((await listOf(p, owner)).g.instance.questions.filter((x) => x.type === 'signup')).toHaveLength(1); // only the Rehearsal
    const oid = (l) => q.options.find((o) => o.label === l).id;
    const L = await listOf(p, leo);
    expect([...mine(L.g, q, 'Leo')]).toEqual([oid('Mic')]);
    const fa = await env.DB.prepare('SELECT extra FROM form_answers WHERE instance_id = ? AND participant_id = ?').bind(p.instance.id, pid('Leo')).first();
    expect(JSON.parse(fa.extra).by[q.id]).toEqual([oid('Mic')]);
    expect([...mine((await listOf(p, matze)).g, q, 'Matze')]).toEqual([oid('Amp')]);
    // No task_assigned events for template items.
    expect(await env.DB.prepare("SELECT 1 FROM poll_events WHERE poll_id = ? AND kind = 'task_assigned'").bind(p.id).first()).toBeNull();
    // Matze ticks the Amp done; then the template gives Mic and Amp to Leo only.
    expect((await api(`${base}/tasks`, { method: 'POST', as: matze, body: { qid: q.id, act: 'done', oid: oid('Amp') } })).status).toBe(200);
    const t2 = { ...t1, id: saved.id, options: t1.options.map((o) => (o.label === 'Mic' ? { ...o, to: [pid('Matze')] } : o)) };
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [t2] } })).status).toBe(200);
    const L2 = await listOf(p, leo), M2 = await listOf(p, matze);
    expect([...mine(L2.g, L2.q, 'Leo')]).toEqual([]); // Leo lost the Mic (not done)
    expect([...mine(M2.g, M2.q, 'Matze')].sort()).toEqual([oid('Amp'), oid('Mic')].sort());
  });

  it('counts questions and lists apart, and keeps lists out of questionnaires', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    const qs = Array.from({ length: 8 }, (_, i) => ({ type: 'yesno', label: 'Q' + i }));
    const ls = Array.from({ length: 8 }, (_, i) => ({ type: 'signup', label: 'L' + i, options: [{ label: 'x' }] }));
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [...qs, ...ls] } })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [...qs, ...ls, { ...ls[0], label: 'L9' }] } })).status).toBe(400);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    const r = await api(base, { method: 'PATCH', as: owner, body: { questions: [{ type: 'group', id: 'g1234567', label: 'Travel' },
      { type: 'signup', label: 'Bring', grp: 'g1234567', options: [{ label: 'x' }] }, { type: 'yesno', label: 'Car?', grp: 'g1234567' }] } });
    expect(r.status).toBe(200);
    const g = (await api(`/api/polls/${p.id}`, { as: owner })).data.instance.questions;
    expect(g.find((q) => q.type === 'signup').grp).toBeUndefined();
    expect(g.find((q) => q.type === 'yesno').grp).toBeTruthy();
  });

  it('pushes what to bring a few hours before the meeting, once per person', async () => {
    const { owner, p, leo, matze, pid, tpl, base } = await band();
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [tpl({ leo: pid('Leo'), matze: pid('Matze') })] } })).status).toBe(200);
    const at = new Date(Date.now() + 3 * 3600e3), date = at.toISOString().slice(0, 10), start = at.getUTCHours();
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date, start, end: Math.min(24, start + 2), title: 'Rehearsal', participants: 'all' }] } })).status).toBe(200);
    const { q } = await listOf(p, leo);
    const oid = (l) => q.options.find((o) => o.label === l).id;
    // Matze packed everything already: nothing to tell him.
    for (const l of ['Amp', 'Headphones']) expect((await api(`${base}/tasks`, { method: 'POST', as: matze, body: { qid: q.id, act: 'done', oid: oid(l) } })).status).toBe(200);
    // The cron's work runs in waitUntil: wait until it has written its row (or the run is over).
    const count = async () => (await env.DB.prepare("SELECT COUNT(*) AS n FROM poll_events WHERE poll_id = ? AND kind = 'bring'").bind(p.id).first()).n;
    const run = async () => { await exports.default.scheduled({ scheduledTime: new Date(), cron: '0 * * * *' }); for (let i = 0; i < 40 && !(await count()); i++) await new Promise((r) => setTimeout(r, 50)); };
    await run();
    const evs = (await env.DB.prepare("SELECT name, tagged, ref FROM poll_events WHERE poll_id = ? AND kind = 'bring'").bind(p.id).all()).results;
    expect(evs).toHaveLength(1);
    expect(evs[0].tagged).toBe(leo.id);
    expect(evs[0].name).toBe('Headphones, Mic');
    expect(JSON.parse(evs[0].ref)).toMatchObject({ d: date, t: 'Rehearsal' });
    await run();
    expect((await env.DB.prepare("SELECT COUNT(*) AS n FROM poll_events WHERE poll_id = ? AND kind = 'bring'").bind(p.id).first()).n).toBe(1);
  });
});
