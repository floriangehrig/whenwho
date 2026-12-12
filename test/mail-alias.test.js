// gmail.com = googlemail.com: one mailbox, one account (docs/features/people-and-contacts.md).
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { allDays, answerAsGuest, api, makePoll, setCode, signIn } from './helpers.js';
import { foldAliases, mainAddress } from '../src/mail-alias.js';

let ip = 0; // sign-in emails are limited per IP
const login = async (email) => {
  const headers = { 'cf-connecting-ip': `10.0.0.${++ip}` };
  expect((await api('/api/auth/code', { method: 'POST', headers, body: { email } })).status).toBe(200);
  const code = await setCode(mainAddress(email.toLowerCase()));
  const r = await api('/api/auth/verify', { method: 'POST', headers, body: { email, code } });
  expect(r.status).toBe(200);
  const cookie = r.headers.get('set-cookie').split(';')[0];
  return (await api('/api/me', { headers: { cookie } })).data.user.email;
};
const accounts = async (name) => (await env.DB.prepare('SELECT id, email FROM users WHERE email LIKE ? ORDER BY email').bind(name + '@%').all()).results;

describe('mail domain aliases', () => {
  it('only folds domains that are the same mailbox', () => {
    expect(mainAddress('ana@GoogleMail.com')).toBe('ana@gmail.com');
    expect(mainAddress('ana@mac.com')).toBe('ana@icloud.com');
    for (const m of ['ana@hotmail.com', 'ana@gmx.de', 'ana@notgooglemail.com', 'ana@acme.com']) expect(mainAddress(m)).toBe(m);
  });

  it('signs in to one account with either address', async () => {
    expect(await login('one@googlemail.com')).toBe('one@gmail.com');
    expect(await login('One@gmail.com')).toBe('one@gmail.com');
    expect(await accounts('one')).toHaveLength(1);
  });

  it('keeps an account made with the alias before, and its polls', async () => {
    const old = await signIn('legacy@googlemail.com');
    await makePoll(old);
    expect(await login('legacy@gmail.com')).toBe('legacy@gmail.com');
    expect(await accounts('legacy')).toEqual([{ id: old.id, email: 'legacy@gmail.com' }]);
  });

  it('keeps two existing accounts apart, each with its own address', async () => {
    await signIn('twin@gmail.com'); await signIn('twin@googlemail.com');
    await foldAliases(env);
    expect(await login('twin@googlemail.com')).toBe('twin@googlemail.com');
    expect(await login('twin@gmail.com')).toBe('twin@gmail.com');
    expect(await accounts('twin')).toHaveLength(2);
  });

  it('claims guest answers stored with the alias', async () => {
    const poll = await makePoll(await signIn());
    expect((await answerAsGuest(poll, 'Gil', allDays(poll), { email: 'gil@gmail.com' })).status).toBeLessThan(300);
    await env.DB.batch(['participants', 'responses'].map((t) => env.DB.prepare(`UPDATE ${t} SET email = 'gil@googlemail.com' WHERE email = 'gil@gmail.com'`)));
    await login('gil@gmail.com');
    const [acct] = await accounts('gil');
    const { results } = await env.DB.prepare('SELECT user_id FROM participants WHERE poll_id = ? AND name = ?').bind(poll.id, 'Gil').all();
    expect(results).toEqual([{ user_id: acct.id }]);
  });

  it('the daily sweep moves stored contacts, groups and requests', async () => {
    const me = await signIn();
    await api('/api/me/favourites', { method: 'POST', as: me, body: { name: 'Bo', email: 'bo@gmail.com' } });
    await api('/api/me/groups', { method: 'POST', as: me, body: { name: 'G', members: [{ name: 'Bo', email: 'bo@gmail.com' }] } });
    await api('/api/me/friends', { method: 'POST', as: me, body: { email: 'bo@gmail.com' } });
    await env.DB.batch([
      env.DB.prepare("UPDATE favourites SET email = 'bo@googlemail.com' WHERE user_id = ?").bind(me.id),
      env.DB.prepare(`UPDATE contact_groups SET members = REPLACE(members, '@gmail.com"', '@googlemail.com"') WHERE user_id = ?`).bind(me.id),
      env.DB.prepare("UPDATE friends SET to_email = 'bo@googlemail.com' WHERE from_id = ?").bind(me.id),
    ]);
    await foldAliases(env);
    const one = (sql) => env.DB.prepare(sql).bind(me.id).first('v');
    expect(await one('SELECT email AS v FROM favourites WHERE user_id = ?')).toBe('bo@gmail.com');
    expect(await one('SELECT members AS v FROM contact_groups WHERE user_id = ?')).toContain('"bo@gmail.com"');
    expect(await one('SELECT to_email AS v FROM friends WHERE from_id = ?')).toBe('bo@gmail.com');
  });
});
