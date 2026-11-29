// The home page's data (docs/features/home-tabs.md): unread chats with mentions, and reply-by dates in Upcoming.
import { env } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { api, day, makePoll, signIn } from './helpers.js';

describe('GET /api/me/polls chat counts', () => {
  it('counts unread messages and the ones that tag me', async () => {
    const owner = await signIn(), other = await signIn();
    const p = await makePoll(owner);
    await env.DB.prepare('INSERT INTO participants (id, poll_id, name, name_key, email, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind('pt_home1', p.id, 'Other', '\u0001' + other.id, other.email, new Date().toISOString(), other.id).run();
    expect((await api(`/api/polls/${p.id}/chat`, { method: 'POST', as: owner, body: { body: 'Hi all' } })).status).toBe(201);
    expect((await api(`/api/polls/${p.id}/chat`, { method: 'POST', as: owner, body: { body: `<@${other.id}> can you bring snacks?` } })).status).toBe(201);

    const mine = (await api('/api/me/polls', { as: other })).data.answered.find((x) => x.id === p.id);
    expect(mine.unread).toBe(2);
    expect(mine.mentions).toBe(1);

    // Opening the chat marks it read: both counts go back to 0.
    await api(`/api/polls/${p.id}/chat`, { as: other });
    const after = (await api('/api/me/polls', { as: other })).data.answered.find((x) => x.id === p.id);
    expect(after.unread).toBe(0);
    expect(after.mentions || 0).toBe(0);
  });
});

describe('GET /api/me/upcoming reply-by dates', () => {
  it('lists the reply-by date of my own open poll as kind deadline, own', async () => {
    const owner = await signIn();
    const p = await makePoll(owner, { deadline: day(2) });
    const r = await api(`/api/me/upcoming?from=${day(0)}&to=${day(13)}`, { as: owner });
    expect(r.data.items).toContainEqual(expect.objectContaining({ poll: p.id, kind: 'deadline', own: true, date: day(2) }));
  });
});

describe('GET /api/me/badge', () => {
  it('counts unread chat messages plus open to-dos, for the app icon badge', async () => {
    const owner = await signIn(), other = await signIn();
    const p = await makePoll(owner);
    await env.DB.prepare('INSERT INTO participants (id, poll_id, name, name_key, email, created_at, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind('pt_badge1', p.id, 'Other', '\u0001' + other.id, other.email, new Date().toISOString(), other.id).run();
    await api(`/api/polls/${p.id}/chat`, { method: 'POST', as: owner, body: { body: 'One' } });
    await api(`/api/polls/${p.id}/chat`, { method: 'POST', as: owner, body: { body: 'Two' } });
    const todo = (await api('/api/me/todo', { as: other })).data.items.length;
    expect(todo).toBeGreaterThan(0); // their availability is still open
    const r = await api('/api/me/badge', { as: other });
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ n: 2 + todo, chat: 2, todo });
    expect((await api('/api/me/badge')).status).toBe(401);
  });
});
