// Ongoing polls (kind 'ongoing', src/ongoing.js). docs/features/ongoing-polls.md
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { mergeEntries, mondayOf, pruneEntries, pushSaved, recheckDue, ruleAnchor, ruleNext, ruleTargets } from '../src/ongoing.js';
import { answerAsGuest, api, day, signIn } from './helpers.js';

const make = async (owner, extra = {}) => {
  const r = await api('/api/polls', { method: 'POST', as: owner, body: { title: 'Game night', kind: 'ongoing', answerMode: 'days', ...extra } });
  expect(r.status).toBe(201);
  const g = await api(`/api/polls/${r.data.id}`, { as: owner });
  return { id: r.data.id, ...g.data };
};
const get = (p, as, headers = {}) => api(`/api/polls/${p.id}`, { as, headers });
const inst = (p) => env.DB.prepare('SELECT * FROM instances WHERE poll_id = ? ORDER BY seq DESC LIMIT 1').bind(p.id).first();
const meet = (date) => JSON.stringify([{ id: 'm1', date, allDay: true }]);

describe('ongoing poll dates', () => {
  it('needs no end date, shows from this week and reaches the horizon (AC 1)', async () => {
    const o = await signIn(), p = await make(o, { horizonDays: 21 });
    expect(p.poll.kind).toBe('ongoing');
    expect(p.poll.horizonDays).toBe(21);
    expect(p.instance.deadline).toBeNull();
    expect(p.dates[0]).toBe(mondayOf(day(0)));
    expect(p.dates[p.dates.length - 1]).toBe(day(21));
  });
  it('rolls with the clock and prunes answers on days that fell out (AC 1, 7)', async () => {
    const o = await signIn(), p = await make(o);
    const a = await answerAsGuest(p, 'Anna', { [day(1)]: 'y' });
    await env.DB.prepare('UPDATE instances SET start_date = ?, end_date = ? WHERE id = ?').bind(day(-200), day(-150), p.instance.id).run();
    await env.DB.prepare('UPDATE responses SET entries = ? WHERE id = ?').bind(JSON.stringify({ [day(-160)]: 'y', [day(-10)]: 'm', [day(1)]: 'y' }), a.data.id).run();
    const g = await get(p, o);
    expect(g.data.instance.status).toBe('open');
    const i = await inst(p);
    expect(i.start_date).toBe(day(-90));
    expect(i.end_date).toBe(day(56));
    const e = JSON.parse(g.data.responses[0].entries ? JSON.stringify(g.data.responses[0].entries) : '{}');
    expect(e).toEqual({ [day(-10)]: 'm', [day(1)]: 'y' });
  });
  it('hides past days when asked, keeping the answers on them (AC 2)', async () => {
    const o = await signIn(), p = await make(o, { pastMode: 'hide' });
    expect(p.poll.pastMode).toBe('hide');
    expect(p.dates[0]).toBe(day(0));
    const grey = await make(o);
    expect(grey.poll.pastMode).toBe('grey');
    // An answer on an earlier day of the stored range is kept when saving again.
    const a = await answerAsGuest(grey, 'Ben', { [day(1)]: 'y' });
    await env.DB.prepare('UPDATE responses SET entries = ? WHERE id = ?').bind(JSON.stringify({ [mondayOf(day(0))]: 'y', [day(1)]: 'y' }), a.data.id).run();
    const r = await api(`/api/polls/${grey.id}/responses/${a.data.id}`, { method: 'PUT', headers: { 'x-edit-key': a.data.editKey }, body: { entries: { [mondayOf(day(0))]: 'y', [day(2)]: 'n' } } });
    expect(r.status).toBe(200);
    const own = await api(`/api/polls/${grey.id}/responses/${a.data.id}`, { headers: { 'x-edit-key': a.data.editKey } });
    expect(own.data.entries).toEqual({ [mondayOf(day(0))]: 'y', [day(2)]: 'n' });
  });
  it('ignores date changes on the round', async () => {
    const o = await signIn(), p = await make(o);
    await api(`/api/polls/${p.id}/instances/${p.instance.id}`, { method: 'PATCH', as: o, body: { startDate: day(30), endDate: day(31) } });
    expect((await get(p, o)).data.dates[0]).toBe(mondayOf(day(0)));
  });
  it('turns old settings into ongoing ones only for ongoing polls', async () => {
    const o = await signIn();
    const bad = await api('/api/polls', { method: 'POST', as: o, body: { title: 'x', kind: 'forever' } });
    expect(bad.status).toBe(400);
  });
});

describe('reminder rules (AC 3)', () => {
  const r7 = { n: 7, unit: 'day', dir: 'before', ref: 'month' };
  const r2w = { n: 2, unit: 'week', dir: 'after', ref: 'meeting' };
  it('"7 days before next month" falls on the 25th (31-day month) and the 22nd in February', () => {
    expect(ruleAnchor(r7, '2026-12-25', {})).toBe('2027-01-01');
    expect(ruleAnchor(r7, '2026-12-24', {})).toBeNull();
    expect(ruleAnchor(r7, '2027-02-22', {})).toBe('2027-03-01');
    expect(ruleNext(r7, '2026-12-10', {})).toBe('2026-12-25');
  });
  it('"2 weeks after the last meeting" counts from each meeting, proposals left out', () => {
    expect(ruleAnchor(r2w, '2026-12-26', { meetings: meet('2026-12-12') })).toBe('2026-12-12');
    expect(ruleAnchor(r2w, '2026-12-26', { meetings: JSON.stringify([{ id: 'x', date: '2026-12-12', proposed: true }]) })).toBeNull();
    expect(ruleAnchor({ n: 1, unit: 'week', dir: 'before', ref: 'week' }, '2026-12-07', {})).toBe('2026-12-14');
  });
  it('reaches everyone, the ones who haven’t answered, or the unconfirmed', () => {
    const rows = [{ id: 'a', mail_to: 'a@x', here: 1, last: '2026-11-01T00:00:00Z' }, { id: 'b', mail_to: 'b@x', here: 0 }, { id: 'c', mail_to: '', here: 0 },
      { id: 'd', mail_to: 'd@x', here: 1, last: '2026-12-09T00:00:00Z' }];
    const poll = { recheck_at: '2026-12-01T00:00:00Z' };
    expect(ruleTargets({ to: 'all' }, rows, poll).map((x) => x.id)).toEqual(['a', 'b', 'd']);
    expect(ruleTargets({ to: 'unanswered' }, rows, poll).map((x) => x.id)).toEqual(['b']);
    expect(ruleTargets({ to: 'unconfirmed' }, rows, poll).map((x) => x.id)).toEqual(['a']);
  });
  it('are saved and validated in Settings, with the next date for each', async () => {
    const o = await signIn(), p = await make(o);
    const bad = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: o, body: { remindRules: [{ n: 1, ref: 'year' }] } });
    expect(bad.status).toBe(400);
    const ok = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: o, body: { remindRules: [{ ...r7, to: 'unanswered' }], recheckAuto: 'month' } });
    expect(ok.status).toBe(200);
    const g = await get(p, o);
    expect(g.data.poll.remindRules).toHaveLength(1);
    expect(g.data.poll.remindRules[0]).toMatchObject({ n: 7, ref: 'month', to: 'unanswered', on: true });
    expect(g.data.poll.recheckAuto).toBe('month');
    expect(g.data.ruleNext[g.data.poll.remindRules[0].id]).toMatch(/^\d{4}-\d{2}-(2[2-5])$/);
    const guest = await get(p, null);
    expect(guest.data.poll.remindRules).toBeUndefined();
  });
  it('"ask everyone" comes due on the 1st or the day after a meeting, once', () => {
    expect(recheckDue({ recheck_auto: 'month' }, '2027-01-01', {})).toBe(true);
    expect(recheckDue({ recheck_auto: 'month', recheck_at: '2027-01-01T08:00:00Z' }, '2027-01-01', {})).toBe(false);
    expect(recheckDue({ recheck_auto: 'meeting' }, '2026-12-13', { meetings: meet('2026-12-12') })).toBe(true);
    expect(recheckDue({ recheck_auto: null }, '2027-01-01', {})).toBe(false);
  });
});

describe('earlier versions and "Still all right?" (AC 4, 5)', () => {
  it('keeps the last 5 saved versions, newest first', async () => {
    const o = await signIn(), p = await make(o);
    const a = await answerAsGuest(p, 'Anna', { [day(1)]: 'y' }), h = { 'x-edit-key': a.data.editKey };
    for (const v of ['n', 'm', 'y', 'n', 'm', 'y']) await api(`/api/polls/${p.id}/responses/${a.data.id}`, { method: 'PUT', headers: h, body: { entries: { [day(1)]: v } } });
    const r = await api(`/api/polls/${p.id}/responses/${a.data.id}`, { headers: h });
    expect(r.data.saved).toHaveLength(5);
    expect(r.data.saved[0].entries).toEqual({ [day(1)]: 'm' });
    expect(r.data.saved.map((x) => x.entries[day(1)])).toEqual(['m', 'n', 'y', 'm', 'n']);
    expect(pushSaved(null, '{}', 'x')).toBeNull();
  });
  it('"Ask everyone" is for managers; confirming makes an answer current without changing it', async () => {
    const o = await signIn(), p = await make(o);
    const a = await answerAsGuest(p, 'Anna', { [day(1)]: 'y' }), h = { 'x-edit-key': a.data.editKey };
    expect((await api(`/api/polls/${p.id}/recheck`, { method: 'POST', headers: h })).status).toBe(403);
    const rc = await api(`/api/polls/${p.id}/recheck`, { method: 'POST', as: o });
    expect(rc.status).toBe(200);
    const g = await get(p, o);
    expect(g.data.poll.recheckAt).toBe(rc.data.recheckAt);
    expect(g.data.responses[0].updatedAt < rc.data.recheckAt).toBe(true); // unconfirmed: counts half on the page
    expect((await api(`/api/polls/${p.id}/responses/${a.data.id}/confirm`, { method: 'POST' })).status).toBe(403);
    const c = await api(`/api/polls/${p.id}/responses/${a.data.id}/confirm`, { method: 'POST', headers: h });
    expect(c.status).toBe(200);
    const g2 = await get(p, o);
    expect(g2.data.responses[0].updatedAt >= rc.data.recheckAt).toBe(true);
    expect(g2.data.responses[0].entries).toEqual({ [day(1)]: 'y' });
  });
  it('keeps saved versions in the account export', async () => {
    const o = await signIn(), p = await make(o);
    const mine = await api(`/api/polls/${p.id}/instances/${p.instance.id}/responses`, { method: 'POST', as: o, body: { entries: { [day(1)]: 'y' } } });
    await api(`/api/polls/${p.id}/responses/${mine.data.id}`, { method: 'PUT', as: o, body: { entries: { [day(1)]: 'n' } } });
    const ex = await api('/api/me/export', { as: o });
    const row = JSON.stringify(ex.data).includes('"saved"');
    expect(row).toBe(true);
  });
});

describe('turning a poll into an ongoing one (AC 6)', () => {
  it('merges every person’s answers by date, newer rounds win, and closes the old rounds', async () => {
    const o = await signIn();
    const c = await api('/api/polls', { method: 'POST', as: o, body: { title: 'Club', kind: 'series', unit: 'month', firstStart: day(0).slice(0, 7), openDays: 7 } });
    const p = { id: c.data.id, ...(await get({ id: c.data.id }, o)).data };
    // An earlier round (seq 0) with Anna's old answers; the current round moves to seq 1.
    await env.DB.prepare('UPDATE instances SET seq = 1 WHERE id = ?').bind(p.instance.id).run();
    await env.DB.prepare("INSERT INTO instances (id, poll_id, seq, start_date, end_date, status, note, meetings, opened_notified, reminded, created_at) VALUES ('old0', ?, 0, ?, ?, 'open', '', ?, 1, 0, ?)")
      .bind(p.id, day(-40), day(-10), meet(day(-20)), new Date().toISOString()).run();
    const a = await answerAsGuest(p, 'Anna', { [p.dates[p.dates.length - 1]]: 'n' });
    const part = await env.DB.prepare('SELECT participant_id, edit_hash FROM responses WHERE id = ?').bind(a.data.id).first();
    await env.DB.prepare("INSERT INTO responses (id, poll_id, instance_id, name, email, comment, entries, edit_hash, participant_id, created_at, updated_at) VALUES ('r0', ?, 'old0', 'Anna', '', '', ?, ?, ?, ?, ?)")
      .bind(p.id, JSON.stringify({ [day(-20)]: 'y', [day(-200)]: 'y', [p.dates[p.dates.length - 1]]: 'y' }), part.edit_hash, part.participant_id, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z').run();
    // Bo only answered the old round.
    const bo = await answerAsGuest({ id: p.id, instance: { id: p.instance.id } }, 'Bo', {});
    await env.DB.prepare("UPDATE responses SET instance_id = 'old0', entries = ? WHERE id = ?").bind(JSON.stringify({ [day(-15)]: 'm' }), bo.data.id).run();
    expect((await api(`/api/polls/${p.id}/convert`, { method: 'POST', headers: { 'x-edit-key': a.data.editKey }, body: { to: 'ongoing' } })).status).toBe(403);
    const r = await api(`/api/polls/${p.id}/convert`, { method: 'POST', as: o, body: { to: 'ongoing' } });
    expect(r.status).toBe(200);
    const g = await get(p, o);
    expect(g.data.poll.kind).toBe('ongoing');
    expect(g.data.instance.id).toBe(p.instance.id);
    expect(g.data.instances.find((i) => i.id === 'old0').status).toBe('closed');
    const anna = g.data.responses.find((x) => x.name === 'Anna'), bob = g.data.responses.find((x) => x.name === 'Bo');
    expect(anna.entries).toEqual({ [day(-20)]: 'y', [p.dates[p.dates.length - 1]]: 'n' }); // newer round wins; days past 90 are left out
    expect(bob.entries).toEqual({ [day(-15)]: 'm' });
    expect(g.data.poll.remindRules).toEqual([expect.objectContaining({ n: 1, unit: 'week', dir: 'before', ref: 'month' })]); // opens 7 days before → reminder
    expect(await env.DB.prepare("SELECT COUNT(*) AS n FROM responses WHERE instance_id = 'old0'").first('n')).toBe(2); // old round stays readable
  });
  it('turns a one-off poll into an ongoing one; weekly schedules can’t', async () => {
    const o = await signIn();
    const c = await api('/api/polls', { method: 'POST', as: o, body: { title: 'Trip', kind: 'single', startDate: day(1), endDate: day(3) } });
    expect((await api(`/api/polls/${c.data.id}/convert`, { method: 'POST', as: o, body: { to: 'ongoing' } })).status).toBe(200);
    const g = await get({ id: c.data.id }, o);
    expect(g.data.poll.kind).toBe('ongoing');
    expect(g.data.dates[g.data.dates.length - 1]).toBe(day(56));
    const w = await api('/api/polls', { method: 'POST', as: o, body: { title: 'Band', kind: 'weekly', answerMode: 'slots' } });
    expect((await api(`/api/polls/${w.data.id}/convert`, { method: 'POST', as: o, body: { to: 'ongoing' } })).status).toBe(400);
  });
  it('merges by date, later lists winning', () => {
    expect(mergeEntries(['{"2026-12-01":"y","2026-12-02":"y"}', '{"2026-12-02":"n"}'], '2026-12-01')).toEqual({ '2026-12-01': 'y', '2026-12-02': 'n' });
    expect(pruneEntries('{"2026-01-01":"y","2026-12-02":"n"}', '2026-12-01')).toBe('{"2026-12-02":"n"}');
    expect(pruneEntries('{"2026-12-02":"n"}', '2026-12-01')).toBeNull();
  });
});
