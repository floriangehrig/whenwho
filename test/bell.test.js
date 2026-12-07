// Notification bell (docs/features/notifications.md → Bell).
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, api, makePoll, signIn } from './helpers.js';

// Events are logged in waitUntil: wait until the bell has `n` rows.
async function bellOf(user, n, headers = {}) {
  for (let i = 0; i < 40; i++) {
    const r = await api('/api/me/bell', { as: user, headers });
    if (r.data.items && r.data.items.length >= n) return r;
    await new Promise((ok) => setTimeout(ok, 25));
  }
  return api('/api/me/bell', { as: user, headers });
}

describe('notification bell', () => {
  it('needs an account', async () => {
    expect((await api('/api/me/bell')).status).toBe(401);
  });

  it('lists what others did, newest first, and keeps read state', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { allowComments: true });
    const mia = await signIn(undefined, 'Mia');
    await answerAs(mia, p, allDays(p));
    const say = (who, text) => api(`/api/polls/${p.id}/chat`, { method: 'POST', as: who, body: { body: text } });
    expect((await say(mia, `Hi <@${owner.id}>, 7 instead of 6?`)).status).toBe(201);
    const r = await bellOf(owner, 2);
    expect(r.status).toBe(200);
    const [chat, ans] = r.data.items;
    expect(chat).toMatchObject({ kind: 'mention', type: 'chat', act: 'reply', unread: true, href: `/?p=${p.id}&chat=1` });
    expect(chat.text).toBe('Mia tagged you in the chat');
    expect(chat.quote).toBe('Hi @Owner, 7 instead of 6?');
    expect(ans).toMatchObject({ kind: 'answer', unread: true, who: { name: 'Mia' } });
    expect(ans.text).toBe('Mia answered');
    expect(r.data.unread).toBe(2);
    // Replying reads the chat (chat_reads), so its row turns read; my own message isn't a row.
    await say(owner, 'Sure');
    const r2 = await api('/api/me/bell', { as: owner });
    expect(r2.data.items[0]).toMatchObject({ id: chat.id, unread: false });
    expect(r2.data.unread).toBe(1);
    expect(r.data.items.some((x) => x.text.includes('Owner'))).toBe(false);

    const de = await api('/api/me/bell', { as: owner, headers: { 'x-lang': 'de' } });
    expect(de.data.items[1].text).toBe('Mia hat geantwortet');

    // Mia sees nothing of her own.
    expect((await api('/api/me/bell', { as: mia })).data.items.filter((x) => x.who && x.who.name === 'Mia')).toEqual([]);

    const one = await api('/api/me/bell', { method: 'POST', as: owner, body: { read: [ans.id] } });
    expect(one.data.unread).toBe(0);
    expect(one.data.items.find((x) => x.id === ans.id).unread).toBe(false);
    expect((await api('/api/me/bell', { method: 'POST', as: owner, body: { read: ['<script>'] } })).status).toBe(400);
    const all = await api('/api/me/bell', { method: 'POST', as: owner, body: { all: true } });
    expect(all.data.unread).toBe(0);
    expect(JSON.parse((await env.DB.prepare('SELECT bell FROM users WHERE id = ?').bind(owner.id).first('bell'))).t).toBeTruthy();

    // Read state is personal data: in the export.
    const ex = await api('/api/me/export', { as: owner });
    expect(JSON.stringify(ex.data)).toContain('"bell"');
  });

  it('leaves out what the person turned off and polls they hid', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner);
    const mia = await signIn(undefined, 'Mia');
    await answerAs(mia, p, allDays(p));
    await bellOf(owner, 1);
    const off = { answers: { p: 0, e: 0 } };
    expect((await api(`/api/polls/${p.id}/notify`, { method: 'PUT', as: owner, body: { prefs: off } })).status).toBe(200);
    expect((await api('/api/me/bell', { as: owner })).data.items).toEqual([]);
    await api(`/api/polls/${p.id}/notify`, { method: 'PUT', as: owner, body: { prefs: null } });
    expect((await api('/api/me/bell', { as: owner })).data.items.length).toBe(1);
    await env.DB.prepare('INSERT INTO poll_hidden (poll_id, user_id, at) VALUES (?, ?, ?)').bind(p.id, owner.id, new Date().toISOString()).run();
    expect((await api('/api/me/bell', { as: owner })).data.items).toEqual([]);
  });
});
