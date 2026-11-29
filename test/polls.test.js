// Creating polls and answering them (docs/features/data-model.md).
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, answerAsGuest, api, day, makePoll, signIn } from './helpers.js';

describe('creating polls', () => {
  it('needs an account', async () => {
    const r = await api('/api/polls', { method: 'POST', body: { title: 'x', kind: 'single', startDate: day(1), endDate: day(2) } });
    expect(r.status).toBe(401);
  });

  it('rejects a range that ends before it starts', async () => {
    const owner = await signIn();
    const r = await api('/api/polls', { method: 'POST', as: owner, body: { title: 'x', kind: 'single', startDate: day(5), endDate: day(1) } });
    expect(r.status).toBe(400);
  });

  it('makes the creator the owner with every capability', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    expect(p.role).toBe('owner');
    expect(p.can).toMatchObject({ see: true, edit: true, manage: true, own: true });
    expect(p.dates).toHaveLength(5);
  });
});

describe('answering', () => {
  it('lets a guest answer and the owner see it', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const r = await answerAsGuest(p, 'Bea', allDays(p));
    expect(r.status).toBe(201);
    expect(r.data.editKey).toBeTruthy();

    const seen = await api(`/api/polls/${p.id}`, { as: owner });
    expect(seen.data.responses.map((x) => x.name)).toEqual(['Bea']);
  });

  it('tells signed-out visitors who invited them (ownerName), not signed-in ones', async () => {
    const owner = await signIn();
    await api('/api/me', { method: 'PATCH', as: owner, body: { name: 'Olga' } });
    const p = await makePoll(owner);
    expect((await api(`/api/polls/${p.id}`)).data.ownerName).toBe('Olga');
    expect((await api(`/api/polls/${p.id}`, { as: await signIn() })).data.ownerName).toBeUndefined();
  });

  it('refuses a second guest answer under the same name', async () => {
    const p = await makePoll(await signIn());
    expect((await answerAsGuest(p, 'Cem', allDays(p))).status).toBe(201);
    expect((await answerAsGuest(p, 'cem', allDays(p, 'n'))).status).toBe(409); // names are unique, case-insensitive
  });

  it('gives a signed-in person one answer per round', async () => {
    const p = await makePoll(await signIn());
    const dee = await signIn(undefined, 'Dee');
    expect((await answerAs(dee, p, allDays(p))).status).toBe(201);
    const again = await answerAs(dee, p, allDays(p));
    expect(again.status).toBe(409);
    expect(again.data.code).toBe('own_answer');
  });

  it('ignores dates outside the round and refuses malformed answers', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const r = await answerAsGuest(p, 'Eli', { [day(30)]: 'y', [p.dates[0]]: 'm' });
    expect(r.status).toBe(201);
    const seen = await api(`/api/polls/${p.id}`, { as: owner });
    expect(seen.data.responses[0].entries).toEqual({ [p.dates[0]]: 'm' });

    expect((await answerAsGuest(p, 'Flo', ['y'])).status).toBe(400);
  });

  it('closes a round for guests but not for the organiser', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const close = await api(`/api/polls/${p.id}/instances/${p.instance.id}`, { method: 'PATCH', as: owner, body: { status: 'closed' } });
    expect(close.status).toBe(200);
    expect((await answerAsGuest(p, 'Fay', allDays(p))).status).toBe(409);
    expect((await answerAs(owner, p, allDays(p))).status).toBe(201);
  });
});

describe('poll password', () => {
  it('asks guests for it and lets the owner in without it', async () => {
    const owner = await signIn();
    const p = await makePoll(owner, { password: 'open sesame' });
    const none = await api(`/api/polls/${p.id}`);
    expect(none.status).toBe(401);
    expect(none.data.needPassword).toBe(true);
    expect((await api(`/api/polls/${p.id}`, { headers: { 'x-poll-password': 'wrong' } })).status).toBe(401);
    expect((await api(`/api/polls/${p.id}`, { headers: { 'x-poll-password': 'open sesame' } })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`, { as: owner })).status).toBe(200);
  });
});

describe('cross-site requests', () => {
  it('blocks changes that carry the session cookie from another site', async () => {
    const owner = await signIn();
    const r = await api('/api/polls', { method: 'POST', as: owner, headers: { origin: 'https://evil.example' },
      body: { title: 'x', kind: 'single', startDate: day(1), endDate: day(2) } });
    expect(r.status).toBe(403);
  });
});
