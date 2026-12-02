// Questions for every meeting: when they open (right away / X days before / after) and which meetings get them (docs/features/questions.md).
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
