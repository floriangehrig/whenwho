// Calendar links (src/feeds.js): the all-polls feed, poll group feeds, their options and busy-only twins.
import { describe, it, expect } from 'vitest';
import { env } from 'cloudflare:test';
import { api, signIn, makePoll, answerAs, allDays, day } from './helpers.js';

const setMeetings = (poll, ms) => env.DB.prepare('UPDATE instances SET meetings = ? WHERE id = ?').bind(JSON.stringify(ms), poll.instance.id).run();
const meet = (id, title, extra = {}) => ({ id, title, date: day(2), start: 18, end: 20, participants: 'all', ...extra });
const ics = async (path) => { const r = await api(path); return { status: r.status, text: String(r.data) }; };

describe('all-polls calendar link', () => {
  it('holds meetings of every poll I own or am in, leaves out hidden polls', async () => {
    const me = await signIn(), other = await signIn();
    const a = await makePoll(me, { title: 'Alpha' }), b = await makePoll(other, { title: 'Beta' }), c = await makePoll(me, { title: 'Gamma' });
    await answerAs(me, b, allDays(b));
    await setMeetings(a, [meet('m1', 'Kickoff')]);
    await setMeetings(b, [meet('m2', 'Dinner')]);
    await setMeetings(c, [meet('m3', 'Secret')]);
    await api(`/api/me/polls/${c.id}/hidden`, { method: 'PUT', as: me, body: { hidden: true } });
    const f = await api('/api/me/feed', { as: me });
    expect(f.status).toBe(200);
    expect(f.data.opts).toEqual({ m: 1, d: 0, v: 0 });
    const { status, text } = await ics(f.data.feed);
    expect(status).toBe(200);
    expect(text).toContain('SUMMARY:Kickoff · Alpha');
    expect(text).toContain('SUMMARY:Dinner · Beta');
    expect(text).not.toContain('Secret');
    // the same link on a second GET
    expect((await api('/api/me/feed', { as: me })).data.feed).toBe(f.data.feed);
  });

  it('adds reply-by dates (only while not answered) and votes when ticked', async () => {
    const me = await signIn(), org = await signIn();
    const p = await makePoll(org, { title: 'Trip', deadline: day(3) });
    const q = await makePoll(org, { title: 'Camp', deadline: day(3) });
    await answerAs(me, p, allDays(p));
    await api(`/api/polls/${q.id}`, { as: me }); // seen, not answered: not in the poll yet → no deadline for q
    await setMeetings(p, [meet('m1', 'Option A', { proposed: true })]);
    const r = await api('/api/me/feed', { method: 'PATCH', as: me, body: { opts: { m: true, d: true, v: true } } });
    expect(r.status).toBe(200);
    expect(r.data.opts).toEqual({ m: 1, d: 1, v: 1 });
    let { text } = await ics(r.data.feed);
    expect(text).toContain('Vote: Option A · Trip');
    expect(text).toContain('STATUS:TENTATIVE');
    expect(text).not.toContain('Reply by · Trip'); // answered
    // The organiser sees reply-by dates of their own open rounds.
    const o = await api('/api/me/feed', { method: 'PATCH', as: org, body: { opts: { m: false, d: true } } });
    ({ text } = await ics(o.data.feed));
    expect(text).toContain('Reply by · Trip');
    expect(text).toContain('Reply by · Camp');
    expect(text).not.toContain('Option A'); // votes off
    expect(text).toContain(`DTSTART;VALUE=DATE:${day(3).replace(/-/g, '')}`);
  });

  it('busy link sends only time blocks, never reply-by dates or votes', async () => {
    const me = await signIn();
    const p = await makePoll(me, { title: 'Private thing', deadline: day(3) });
    await setMeetings(p, [meet('m1', 'Therapy', { location: 'Somewhere' }), meet('m2', 'Maybe', { proposed: true })]);
    const r = await api('/api/me/feed', { method: 'PATCH', as: me, body: { opts: { m: true, d: true, v: true } } });
    const { status, text } = await ics(r.data.busyFeed);
    expect(status).toBe(200);
    expect(text).toContain('SUMMARY:Busy');
    expect(text).not.toMatch(/Therapy|Somewhere|Private thing|Maybe|Reply by/);
    expect((text.match(/BEGIN:VEVENT/g) || []).length).toBe(1);
  });

  it('a new link kills both old links; bad options are refused; tokens stay out of the export', async () => {
    const me = await signIn();
    const old = (await api('/api/me/feed', { as: me })).data;
    const r = await api('/api/me/feed/reset', { method: 'POST', as: me });
    expect(r.data.feed).not.toBe(old.feed);
    expect((await ics(old.feed)).status).toBe(404);
    expect((await ics(old.busyFeed)).status).toBe(404);
    expect((await ics(r.data.busyFeed)).status).toBe(200);
    expect((await api('/api/me/feed', { method: 'PATCH', as: me, body: { opts: { m: false, d: false, v: false } } })).status).toBe(400);
    expect((await api('/api/me/feed', { method: 'PATCH', as: me, body: { opts: { m: 'yes' } } })).status).toBe(400);
    expect((await api('/api/me/feed', {})).status).toBe(401);
    const ex = await api('/api/me/export', { as: me });
    const u = ex.data.users[0];
    expect(u.feed_opts).toBeDefined();
    expect(u.feed_token).toBeUndefined();
    expect(u.feed_busy_token).toBeUndefined();
  });
});

describe('poll group calendar options', () => {
  it('saves opts on the group and applies them to its feed', async () => {
    const me = await signIn();
    const p = await makePoll(me, { title: 'Club', deadline: day(3) });
    await setMeetings(p, [meet('m1', 'Night')]);
    const g = await api('/api/me/poll-groups', { method: 'POST', as: me, body: { name: 'Fun', polls: [p.id] } });
    expect(g.data.group.opts).toEqual({ m: 1, d: 0, v: 0 });
    let { text } = await ics(g.data.group.feed);
    expect(text).toContain('Night · Club');
    expect(text).not.toContain('Reply by');
    const u = await api(`/api/me/poll-groups/${g.data.group.id}`, { method: 'PATCH', as: me, body: { opts: { m: false, d: true } } });
    expect(u.data.group.opts).toEqual({ m: 0, d: 1, v: 0 });
    ({ text } = await ics(u.data.group.feed));
    expect(text).toContain('Reply by · Club');
    expect(text).not.toContain('Night');
    // busy twin still sends the meeting block
    ({ text } = await ics(u.data.group.busyFeed));
    expect(text).toContain('SUMMARY:Busy');
    const list = await api('/api/me/poll-groups', { as: me });
    expect(list.data.groups[0].opts).toEqual({ m: 0, d: 1, v: 0 });
  });
});
