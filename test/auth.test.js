// Sign-in by emailed code (docs/features/accounts-and-roles.md).
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { api, setCode } from './helpers.js';

const cookieOf = (r) => (r.headers.get('set-cookie') || '').split(';')[0];

describe('sign-in by code', () => {
  it('signs in with the emailed code, once', async () => {
    const email = 'Ana@Example.com';
    expect((await api('/api/auth/code', { method: 'POST', body: { email } })).status).toBe(200);
    const code = await setCode('ana@example.com');

    const wrong = await api('/api/auth/verify', { method: 'POST', body: { email, code: '000000' } });
    expect(wrong.status).toBe(401);

    const ok = await api('/api/auth/verify', { method: 'POST', body: { email, code } });
    expect(ok.status).toBe(200);
    const cookie = cookieOf(ok);
    expect(cookie).toMatch(/^ww_session=/);

    const me = await api('/api/me', { headers: { cookie } });
    expect(me.status).toBe(200);
    expect(me.data.email ?? me.data.user?.email).toBe('ana@example.com'); // stored lower-cased

    const again = await api('/api/auth/verify', { method: 'POST', body: { email, code } });
    expect(again.status).toBe(401); // a code works only once
  });

  it('stores only a hash of the code', async () => {
    await api('/api/auth/code', { method: 'POST', body: { email: 'hash@example.com' } });
    const row = await env.DB.prepare('SELECT code_hash FROM login_codes WHERE email = ?').bind('hash@example.com').first();
    expect(row.code_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('blocks sign-in requests from another site', async () => {
    const r = await api('/api/auth/code', { method: 'POST', body: { email: 'x@example.com' }, headers: { origin: 'https://evil.example' } });
    expect(r.status).toBe(403);
  });
});
