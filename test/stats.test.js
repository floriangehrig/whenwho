import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { count, countMail, snapshot } from '../src/stats.js';
import { ORIGIN, allDays, answerAsGuest, api, day, makePoll, setCode, signIn } from './helpers.js';

const n = async (metric) => (await env.DB.prepare('SELECT n FROM daily_stats WHERE metric = ? AND day = ?').bind(metric, day()).first('n')) || 0;
const call = (path, as, vars = {}) => worker.fetch(new Request(ORIGIN + path, { headers: as ? { cookie: as.cookie } : {} }), { ...env, ...vars }, { waitUntil() {} });
const login = async (email) => {
  await api('/api/auth/code', { method: 'POST', body: { email } });
  return api('/api/auth/verify', { method: 'POST', body: { email, code: await setCode(email) } });
};
beforeEach(() => env.DB.prepare("DELETE FROM daily_stats WHERE metric != 'counting'").run());
afterEach(() => vi.unstubAllGlobals());

describe('counting', () => {
  it('counts sign-ins, and sign-ups only for new accounts', async () => {
    expect((await login('new@example.com')).status).toBe(200);
    expect((await login('new@example.com')).status).toBe(200);
    expect([await n('login'), await n('signup')]).toEqual([2, 1]);
  });
  it('counts polls and answers', async () => {
    const poll = await makePoll(await signIn());
    expect((await answerAsGuest(poll, 'Ana', allDays(poll))).status).toBe(201);
    expect([await n('poll'), await n('answer')]).toEqual([1, 1]);
  });
  it('counts emails per recipient and type, failures apart, and collects runs in a tally', async () => {
    await countMail(env, [{ kind: 'invite', to: ['a@x.de'], bcc: ['b@x.de', 'c@x.de'] }, { kind: 'bogus', to: ['d@x.de'] }], true);
    await countMail(env, [{ kind: 'code', to: ['a@x.de'] }], false);
    expect([await n('mail.invite'), await n('mail.other'), await n('mail.code'), await n('mail_fail')]).toEqual([3, 1, 0, 1]);
    const tally = {};
    await countMail(env, [{ kind: 'digest', to: ['a@x.de'], tally }], true);
    expect([tally, await n('mail.digest')]).toEqual([{ 'mail.digest': 1 }, 0]);
  });
  it('counts the sign-in email the Worker really sends, without leaking kind to Resend', async () => {
    for (const [ok, want] of [[true, [1, 0]], [false, [1, 1]]]) {
      let sent;
      vi.stubGlobal('fetch', async (u, o) => { sent = JSON.parse(o.body); return new Response('{}', { status: ok ? 200 : 500 }); });
      await worker.fetch(new Request(ORIGIN + '/api/auth/code', { method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email: `m${ok}@example.com` }) }),
        { ...env, RESEND_API_KEY: 'x', MAIL_FROM: 'noreply@example.com' }, { waitUntil() {} });
      expect(sent.kind).toBeUndefined();
      expect([await n('mail.code'), await n('mail_fail')]).toEqual(want);
    }
  });
  it('never throws when the database fails', async () => {
    await expect(count({ DB: { prepare() { throw new Error('down'); } } }, { login: 1 })).resolves.toBeUndefined();
  });
});

describe('GET /api/stats', () => {
  it('is 404 for guests, other accounts and when STATS_EMAIL is unset', async () => {
    const me = await signIn(), other = await signIn();
    expect((await call('/api/stats', null, { STATS_EMAIL: me.email })).status).toBe(404);
    expect((await call('/api/stats', other, { STATS_EMAIL: me.email })).status).toBe(404);
    expect((await call('/api/stats', me)).status).toBe(404);
    expect((await (await call('/api/me', other, { STATS_EMAIL: me.email })).json()).user.stats).toBeUndefined();
  });
  it('gives the owner totals, gaps before counting started, and past snapshots', async () => {
    const me = await signIn(), vars = { STATS_EMAIL: ' ' + me.email.toUpperCase() };
    expect((await (await call('/api/me', me, vars)).json()).user.stats).toBe(true);
    await snapshot(env); // today's: a later change must not be read from it, today is live
    await env.DB.prepare("INSERT INTO daily_stats VALUES (?, 'total.users', 41)").bind(day(-1)).run();
    await count(env, { login: 2 });
    const d = await (await call('/api/stats?days=7', me, vars)).json();
    expect(d.days).toHaveLength(7);
    expect(d.days[6]).toBe(day());
    expect(d.metrics.login).toEqual([null, null, null, null, null, null, 2]);
    expect(d.metrics.answer[0]).toBe(0);
    expect(d.metrics.users.slice(5)).toEqual([41, d.total.users]);
    expect((await (await call('/api/stats?days=999', me, vars)).json()).days).toHaveLength(30);
  });
});
