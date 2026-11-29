// GDPR: export and account deletion (docs/features/data-rights.md).
import { describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { allDays, answerAs, api, makePoll, setCode, signIn } from './helpers.js';

const CHAT_EMOJI = '👍';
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

  // Ana answers and chats in Bo's poll, Bo tags and Ana reacts; then Ana deletes her account with or without keep.
  async function anaInBosPoll() {
    const ana = await signIn(undefined, 'Ana'), bo = await signIn(undefined, 'Bo');
    const poll = await makePoll(bo);
    expect((await answerAs(ana, poll, allDays(poll))).status).toBe(201);
    const say = async (who, text) => (await api(`/api/polls/${poll.id}/chat`, { method: 'POST', as: who, body: { body: text } })).data.message;
    const mine = await say(ana, 'I can bring cake');
    const bos = await say(bo, `<@${ana.id}> great, thanks!`);
    expect((await api(`/api/polls/${poll.id}/chat/${bos.id}/react`, { method: 'POST', as: ana, body: { emoji: CHAT_EMOJI } })).status).toBe(200);
    return { ana, bo, poll, mine, bos };
  }
  async function deleteAs(user, extra = {}) {
    await api('/api/me/delete', { method: 'POST', as: user, body: {} });
    const code = await setCode('delete:' + user.id);
    return api('/api/me/delete/verify', { method: 'POST', as: user, body: { code, ...extra } });
  }

  it('deletes answers, messages and reactions in other polls by default, and retags mentions', async () => {
    const { ana, bo, poll, bos } = await anaInBosPoll();
    const r = await deleteAs(ana);
    expect(r.status).toBe(200);
    expect(r.data.kept).toBe(false);
    expect(await count('SELECT COUNT(*) AS n FROM responses WHERE poll_id = ?', poll.id)).toBe(0);
    expect(await count('SELECT COUNT(*) AS n FROM participants WHERE poll_id = ?', poll.id)).toBe(0);
    const left = (await env.DB.prepare('SELECT id, user_id, body, reactions FROM messages WHERE poll_id = ?').bind(poll.id).all()).results;
    expect(left.map((m) => m.id)).toEqual([bos.id]);
    expect(left[0].body).toBe('<@deleted> great, thanks!');
    expect(JSON.parse(left[0].reactions)).toEqual({});
    expect(JSON.stringify(left)).not.toContain(ana.id);
    expect(left[0].user_id).toBe(bo.id);
  });

  it('keeps answers, messages and reactions in other polls anonymously when asked', async () => {
    const { ana, bo, poll, mine, bos } = await anaInBosPoll();
    await env.DB.prepare('UPDATE participants SET share_busy = 1 WHERE user_id = ?').bind(ana.id).run();
    const r = await deleteAs(ana, { keep: true });
    expect(r.status).toBe(200);
    expect(r.data.kept).toBe(true);
    expect(await count('SELECT COUNT(*) AS n FROM users WHERE id = ?', ana.id)).toBe(0);

    // The answer stays, without name, email, account or edit key.
    const part = await env.DB.prepare('SELECT * FROM participants WHERE poll_id = ?').bind(poll.id).first();
    expect(part).toMatchObject({ user_id: null, name: '', email: '', role: '', share_busy: 0 });
    expect(part.name_key).toBe('\u0002' + part.id);
    const resp = await env.DB.prepare('SELECT * FROM responses WHERE poll_id = ?').bind(poll.id).first();
    expect(resp).toMatchObject({ participant_id: part.id, name: '', email: '', edit_hash: '' });
    expect(JSON.parse(resp.entries)).toEqual(allDays(poll));

    // Messages and the reaction move to the shared "deleted" id; nothing points at Ana any more.
    const msgs = (await env.DB.prepare('SELECT * FROM messages WHERE poll_id = ? ORDER BY created_at').bind(poll.id).all()).results;
    expect(msgs.map((m) => [m.id, m.user_id])).toEqual([[mine.id, 'deleted'], [bos.id, bo.id]]);
    expect(msgs[1].body).toBe('<@deleted> great, thanks!');
    expect(JSON.parse(msgs[1].reactions)).toEqual({ [CHAT_EMOJI]: ['deleted'] });
    const all = JSON.stringify([part, resp, msgs]);
    expect(all).not.toContain(ana.id);
    expect(all).not.toContain(ana.email);

    // Bo's chat shows them as "Deleted account" (German with x-lang), and nobody can tag that id.
    const chat = await api(`/api/polls/${poll.id}/chat`, { as: bo });
    expect(chat.data.people.deleted.name).toBe('Deleted account');
    expect(chat.data.members).not.toContain('deleted');
    const de = await api(`/api/polls/${poll.id}/chat`, { as: bo, headers: { 'x-lang': 'de' } });
    expect(de.data.people.deleted.name).toBe('Gelöschtes Konto');
  });

  it('nobody can edit an anonymized answer', async () => {
    const { ana, poll } = await anaInBosPoll();
    await deleteAs(ana, { keep: true });
    const resp = await env.DB.prepare('SELECT id FROM responses WHERE poll_id = ?').bind(poll.id).first();
    const url = `/api/polls/${poll.id}/responses/${resp.id}`;
    const guest = await api(url, { method: 'PUT', body: { entries: {} }, headers: { 'x-edit-name': '' } });
    expect([401, 403]).toContain(guest.status);
    const someone = await signIn();
    expect([401, 403]).toContain((await api(url, { method: 'PUT', as: someone, body: { entries: {} } })).status);
  });

  it('a delete code cannot sign anyone in', async () => {
    const ana = await signIn();
    await api('/api/me/delete', { method: 'POST', as: ana, body: {} });
    const code = await setCode('delete:' + ana.id);
    const r = await api('/api/auth/verify', { method: 'POST', body: { email: 'delete:' + ana.id, code } });
    expect(r.status).not.toBe(200);
  });
});
