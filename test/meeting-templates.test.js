// Questions for every meeting: when they open (right away / X days before / after) and which meetings get them (docs/features/questions.md).
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

const RATE = { type: 'rating', label: 'How was it?', open: 'after', days: 1 };
const PREP = { type: 'long', label: 'Anything to prepare?', open: 'before', days: 2, meets: ['Kickoff'] };
const SNACKS = { type: 'signup', label: 'Who brings snacks?', options: [{ label: 'Chips' }], open: 'after', days: 3 };

describe('meeting question templates', () => {
  it('keeps timing and meetings, drops timing on to-do lists, caps days and count', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [RATE, PREP, SNACKS] });
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const [r, pr, sn] = g.data.poll.meetQuestions;
    expect([r.open, r.days, r.meets]).toEqual(['after', 1, undefined]);
    expect([pr.open, pr.days, pr.meets]).toEqual(['before', 2, ['Kickoff']]);
    expect([sn.open, sn.days]).toEqual([undefined, undefined]);
    const bad = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [{ ...RATE, days: 31 }] } });
    expect(bad.status).toBe(400);
    const many = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: Array.from({ length: 9 }, (_, i) => ({ type: 'short', label: 'Q' + i })) } });
    expect(many.status).toBe(400);
  });

  it('gives matching meetings before / after copies with Apply on, and follows timing changes', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { meetQuestions: [RATE, PREP], meetApply: true });
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    const r = await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(5), start: 18, end: 20, title: 'Kickoff' }, { date: day(9), start: 18, end: 20, title: 'Jam' }] } });
    expect(r.status).toBe(200);
    const g = await api(`/api/polls/${p.id}`, { as: owner });
    const ms = g.data.instance.meetings, kick = ms.find((m) => m.title === 'Kickoff'), jam = ms.find((m) => m.title === 'Jam');
    const qs = g.data.instance.questions;
    const rates = qs.filter((q) => q.label === 'How was it?'), preps = qs.filter((q) => q.label === 'Anything to prepare?');
    expect(rates.map((q) => q.link.ids[0]).sort()).toEqual([kick.id, jam.id].sort());
    expect(rates[0].link).toMatchObject({ to: 'after', days: 1 });
    expect(rates[0].link.when).toBeUndefined();
    expect(preps.length).toBe(1);
    expect(preps[0].link).toEqual({ to: 'after', ids: [kick.id], when: 'before', days: 2 });
    // Template switched to "right away" and limited to Jam: the Kickoff copy goes, the Jam copy becomes a plain meeting question.
    const tp = g.data.poll.meetQuestions;
    const u = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions: [{ ...tp[0], open: undefined, days: undefined, meets: ['Jam'] }, tp[1]] } });
    expect(u.status).toBe(200);
    const g2 = await api(`/api/polls/${p.id}`, { as: owner });
    const r2 = g2.data.instance.questions.filter((q) => q.label === 'How was it?');
    expect(r2.length).toBe(1);
    expect(r2[0].link).toEqual({ to: 'meetings', ids: [jam.id] });
  });

  it('stores the Not open yet setting and sends it to everyone', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    expect((await api(`/api/polls/${p.id}`)).data.poll.hideLater).toBe(false);
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { hideLater: true } })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`)).data.poll.hideLater).toBe(true);
  });
});

// Templates are the one home of meeting questions: they always apply, and a change reaches the meetings the organiser picks.
describe('meeting templates as the single source', () => {
  const ASK = { type: 'radio', label: 'Where do we meet?', options: [{ label: 'Studio' }, { label: 'Park' }] };
  async function setup(meetings, poll = {}) {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, poll);
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings } })).status).toBe(200);
    const get = async () => (await api(`/api/polls/${p.id}`, { as: owner })).data;
    const setTpls = (meetQuestions, meetScope) => api(`/api/polls/${p.id}`, { method: 'PATCH', as: owner, body: { meetQuestions, ...(meetScope ? { meetScope } : {}) } });
    return { owner, p, base, get, setTpls };
  }
  const copies = (d, label) => d.instance.questions.filter((q) => q.mtpl && q.label.startsWith(label));
  const idOf = (d, title) => d.instance.meetings.find((m) => m.title === title).id;

  it('applies with “Apply to all meetings” off, and past meetings get no new copies', async () => {
    const s = await setup([{ date: day(-3), start: 18, end: 20, title: 'Old' }, { date: day(4), start: 18, end: 20, title: 'Next' }]);
    expect((await s.setTpls([ASK])).status).toBe(200);
    const d = await s.get();
    expect(copies(d, 'Where').map((q) => q.link.ids[0])).toEqual([idOf(d, 'Next')]);
    // “All meetings, past ones too” reaches the past one as well.
    expect((await s.setTpls([{ ...d.poll.meetQuestions[0], label: 'Where do we meet now?' }], 'all')).status).toBe(200);
    const d2 = await s.get();
    expect(copies(d2, 'Where').map((q) => q.label)).toEqual(['Where do we meet now?', 'Where do we meet now?']);
  });

  it('scope new keeps planned copies, upcoming updates them but freezes past ones', async () => {
    const s = await setup([{ date: day(-3), start: 18, end: 20, title: 'Old' }, { date: day(4), start: 18, end: 20, title: 'Next' }]);
    await s.setTpls([ASK], 'all');
    let d = await s.get();
    const tp = d.poll.meetQuestions[0];
    await s.setTpls([{ ...tp, label: 'V2' }], 'new');
    d = await s.get();
    expect(copies(d, '').map((q) => [q.label, !!q.mh])).toEqual([['Where do we meet?', false], ['Where do we meet?', false]]);
    // A meeting added later gets the new version.
    const ms = d.instance.meetings;
    await api(s.base, { method: 'PATCH', as: s.owner, body: { meetings: [...ms, { date: day(8), start: 18, end: 20, title: 'Later' }] } });
    d = await s.get();
    expect(copies(d, 'V2').map((q) => q.link.ids[0])).toEqual([idOf(d, 'Later')]);
    await s.setTpls([{ ...tp, label: 'V3' }], 'upcoming');
    d = await s.get();
    const by = Object.fromEntries(copies(d, '').map((q) => [d.instance.meetings.find((m) => m.id === q.link.ids[0]).title, q.label]));
    expect(by).toEqual({ Old: 'Where do we meet?', Next: 'V3', Later: 'V3' });
  });

  it('adopts a loose question that matches a template instead of adding a second one', async () => {
    const s = await setup([{ date: day(4), start: 18, end: 20, title: 'Next' }]);
    let d = await s.get();
    const mid = idOf(d, 'Next');
    await api(s.base, { method: 'PATCH', as: s.owner, body: { questions: [{ ...ASK, label: 'where do we meet? ', link: { to: 'meetings', ids: [mid] } }] } });
    await s.setTpls([ASK]);
    d = await s.get();
    const qs = d.instance.questions.filter((q) => /where/i.test(q.label));
    expect(qs.length).toBe(1);
    expect(qs[0].mtpl).toBe(d.poll.meetQuestions[0].id);
  });

  it('a copy deleted by hand stays deleted', async () => {
    const s = await setup([{ date: day(4), start: 18, end: 20, title: 'A' }, { date: day(6), start: 18, end: 20, title: 'B' }]);
    await s.setTpls([ASK]);
    let d = await s.get();
    const gone = copies(d, 'Where').find((q) => q.link.ids[0] === idOf(d, 'A'));
    expect((await api(s.base, { method: 'PATCH', as: s.owner, body: { questions: d.instance.questions.filter((q) => q.id !== gone.id) } })).status).toBe(200);
    await api(s.base, { method: 'PATCH', as: s.owner, body: { meetings: d.instance.meetings } }); // a resync
    d = await s.get();
    expect(copies(d, 'Where').map((q) => q.link.ids[0])).toEqual([idOf(d, 'B')]);
    expect(d.poll.meetQuestions[0].skip).toBeUndefined(); // server-only
  });

  it('keeps answered copies when the type changes, and drops unanswered copies of a removed template', async () => {
    const s = await setup([{ date: day(4), start: 18, end: 20, title: 'A', participants: 'all' }, { date: day(6), start: 18, end: 20, title: 'B', participants: 'all' }]);
    await s.setTpls([ASK]);
    let d = await s.get();
    const qa = copies(d, 'Where').find((q) => q.link.ids[0] === idOf(d, 'A'));
    const t = new Date().toISOString(); // an answer to that copy (stored directly: who may answer is not what this test is about)
    await env.DB.prepare('INSERT INTO form_answers (id, poll_id, instance_id, participant_id, extra, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind('fa' + qa.id, s.p.id, s.p.instance.id, 'pt' + qa.id, JSON.stringify({ a: { [qa.id]: qa.options[0].id } }), t, t).run();
    await s.setTpls([{ ...d.poll.meetQuestions[0], type: 'short', options: undefined }]);
    d = await s.get();
    const by = Object.fromEntries(copies(d, 'Where').map((q) => [q.link.ids[0], q.type]));
    expect(by).toEqual({ [idOf(d, 'A')]: 'radio', [idOf(d, 'B')]: 'short' });
    await s.setTpls([]);
    d = await s.get();
    expect(d.instance.questions.filter((q) => q.label.startsWith('Where')).map((q) => q.id)).toEqual([qa.id]);
  });
});
