// Guests (no account): keeping answers when signing up, deleting their data (docs/features/guest-mode.md).
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { allDays, answerAs, answerAsGuest, api, makePoll, setCode, signIn } from './helpers.js';

const count = (sql, ...args) => env.DB.prepare(sql).bind(...args).first('n');
const respUrl = (p, rid) => `/api/polls/${p.id}/responses/${rid}`;

describe('name-only proof', () => {
  it('can’t delete a guest answer, the edit key can', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const a = await answerAsGuest(p, 'Kim', allDays(p));
    expect(a.status).toBe(201);
    const byName = await api(respUrl(p, a.data.id), { method: 'DELETE', headers: { 'x-edit-name': 'Kim' } });
    expect(byName.status).toBe(403);
    // The name still opens the answer for editing (the "is that you?" path).
    expect((await api(respUrl(p, a.data.id), { headers: { 'x-edit-name': 'Kim' } })).status).toBe(200);
    const byKey = await api(respUrl(p, a.data.id), { method: 'DELETE', headers: { 'x-edit-key': a.data.editKey } });
    expect(byKey.status).toBe(200);
  });
});

describe('claim guest answers on sign-up', () => {
  it('moves an answer given without email into the account', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const a = await answerAsGuest(p, 'Lou', allDays(p));
    const lou = await signIn(undefined, 'Lou');
    const r = await api('/api/me/claim-guest', { method: 'POST', as: lou, body: { items: [{ poll: p.id, rid: a.data.id, key: a.data.editKey }] } });
    expect(r.status).toBe(200);
    expect(r.data.claimed).toEqual([p.id]);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE poll_id = ? AND user_id = ?', p.id, lou.id)).toBe(1);
    // The poll is now in the account's list.
    const mine = await api('/api/me/polls', { as: lou });
    expect(JSON.stringify(mine.data)).toContain(p.id);
  });

  it('ignores a wrong key and never claims by name', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const a = await answerAsGuest(p, 'Max', allDays(p));
    const eve = await signIn(undefined, 'Max');
    const r = await api('/api/me/claim-guest', { method: 'POST', as: eve, body: { items: [{ poll: p.id, rid: a.data.id, key: 'wrong' }, { poll: p.id, rid: a.data.id, key: 'Max' }] } });
    expect(r.status).toBe(200);
    expect(r.data.claimed).toEqual([]);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE poll_id = ? AND user_id IS NULL', p.id)).toBe(1);
  });

  it('merges into the account’s own row, so nobody appears twice', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const a = await answerAsGuest(p, 'Noa', allDays(p, 'm'));
    const noa = await signIn(undefined, 'Noa');
    expect((await answerAs(noa, p, allDays(p))).status).toBe(201);
    await api('/api/me/claim-guest', { method: 'POST', as: noa, body: { items: [{ poll: p.id, rid: a.data.id, key: a.data.editKey }] } });
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE poll_id = ? AND user_id != ?', p.id, owner.id)).toBe(1);
    expect(await count('SELECT COUNT(*) AS n FROM responses WHERE poll_id = ?', p.id)).toBe(1);
  });

  it('needs an account and says when more are left', async () => {
    expect((await api('/api/me/claim-guest', { method: 'POST', body: { items: [] } })).status).toBe(401);
    const u = await signIn();
    const items = Array.from({ length: 8 }, () => ({ poll: 'abcdefgh', rid: 'abcdefgh', key: 'x' }));
    const r = await api('/api/me/claim-guest', { method: 'POST', as: u, body: { items } });
    expect(r.data.more).toBe(true);
  });
});

describe('delete my data in one poll (guest)', () => {
  it('removes the person, all rounds and needs the key', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const a = await answerAsGuest(p, 'Ola', allDays(p), { email: 'ola@example.com' });
    const url = `/api/polls/${p.id}/me?rid=${a.data.id}`;
    expect((await api(url, { method: 'DELETE', headers: { 'x-edit-name': 'Ola' } })).status).toBe(403);
    expect((await api(url, { method: 'DELETE', as: owner, headers: { 'x-edit-key': a.data.editKey } })).status).toBe(400);
    expect((await api(url, { method: 'DELETE', headers: { 'x-edit-key': a.data.editKey } })).status).toBe(200);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE poll_id = ? AND user_id IS NULL', p.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM responses WHERE poll_id = ?', p.id)).toBe(0);
  });
});

describe('guest data by email', () => {
  it('exports and deletes only guest entries for that address, with the emailed code', async () => {
    const owner = await signIn();
    const p1 = await makePoll(owner), p2 = await makePoll(owner);
    await answerAsGuest(p1, 'Pia', allDays(p1), { email: 'pia@example.com' });
    await answerAsGuest(p2, 'Pia P', allDays(p2), { email: 'PIA@example.com' });
    await answerAsGuest(p1, 'Quinn', allDays(p1), { email: 'quinn@example.com' });

    expect((await api('/api/auth/guest-data', { method: 'POST', body: { email: 'pia@example.com' } })).status).toBe(200);
    let code = await setCode('guest,pia@example.com');
    // The code can't sign anyone in.
    expect((await api('/api/auth/verify', { method: 'POST', body: { email: 'pia@example.com', code } })).status).toBe(401);
    const ex = await api('/api/auth/guest-data/export', { method: 'POST', body: { email: 'pia@example.com', code } });
    expect(ex.status).toBe(200);
    expect(ex.data.responses).toHaveLength(2);
    expect(JSON.stringify(ex.data)).not.toContain('quinn');
    expect(JSON.stringify(ex.data)).not.toMatch(/_hash"/);

    await api('/api/auth/guest-data', { method: 'POST', body: { email: 'pia@example.com' } });
    code = await setCode('guest,pia@example.com');
    const del = await api('/api/auth/guest-data/delete', { method: 'POST', body: { email: 'pia@example.com', code } });
    expect(del.status).toBe(200);
    expect(del.data).toMatchObject({ people: 2, answers: 2 });
    expect(await count("SELECT COUNT(*) AS n FROM participants WHERE LOWER(email) = 'pia@example.com'")).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM participants WHERE email = 'quinn@example.com'")).toBe(1);
    // A used code is gone.
    expect((await api('/api/auth/guest-data/delete', { method: 'POST', body: { email: 'pia@example.com', code } })).status).toBe(401);
  });

  it('leaves accounts alone', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const ria = await signIn('ria@example.com', 'Ria');
    await answerAs(ria, p, allDays(p));
    await api('/api/auth/guest-data', { method: 'POST', body: { email: 'ria@example.com' } });
    const code = await setCode('guest,ria@example.com');
    const del = await api('/api/auth/guest-data/delete', { method: 'POST', body: { email: 'ria@example.com', code } });
    expect(del.data.people).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE user_id = ?', ria.id)).toBe(1);
  });
});
