// GDPR: export and account deletion (docs/features/data-rights.md).
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { allDays, answerAs, api, makePoll, setCode, signIn } from './helpers.js';

const count = (sql, ...args) => env.DB.prepare(sql).bind(...args).first('n');

describe('your data', () => {
  it('exports the account with its polls and leaves out secrets', async () => {
    const ana = await signIn(undefined, 'Ana');
    const p = await makePoll(ana, { title: 'Ana’s poll', password: 'pw' });
    const r = await api('/api/me/export', { as: ana });
    expect(r.status).toBe(200);
    const text = JSON.stringify(r.data);
    expect(text).toContain('Ana’s poll');
    expect(text).toContain(p.id);
    expect(text).not.toMatch(/"[a-z_]*_hash"\s*:/); // hashed secrets are stripped
    expect(text).not.toContain('token_hash');
  });

  it('deletes the account, its polls and its answers elsewhere, with the emailed code', async () => {
    const ana = await signIn(undefined, 'Ana');
    const own = await makePoll(ana);
    const bo = await signIn(undefined, 'Bo');
    const other = await makePoll(bo);
    expect((await answerAs(ana, other, allDays(other))).status).toBe(201);

    expect((await api('/api/me/delete', { method: 'POST', as: ana, body: {} })).status).toBe(200);
    const code = await setCode('delete:' + ana.id);
    const r = await api('/api/me/delete/verify', { method: 'POST', as: ana, body: { code } });
    expect(r.status).toBe(200);

    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', ana.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?', ana.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM polls WHERE id = ?', own.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE user_id = ?', ana.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM responses WHERE poll_id = ?', other.id)).toBe(0);
    // Bo's poll itself stays.
    expect(await count('SELECT COUNT(*) AS n FROM polls WHERE id = ?', other.id)).toBe(1);
  });

  it('a delete code cannot sign anyone in', async () => {
    const ana = await signIn();
    await api('/api/me/delete', { method: 'POST', as: ana, body: {} });
    const code = await setCode('delete:' + ana.id);
    const r = await api('/api/auth/verify', { method: 'POST', body: { email: 'delete:' + ana.id, code } });
    expect(r.status).not.toBe(200);
  });
});
