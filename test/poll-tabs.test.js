// Poll tabs: switching optional tabs off, and the "new since you last looked" timestamps for Docs / Costs. docs/features/poll-tabs.md
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, api, makePoll, signIn } from './helpers.js';

const getPoll = (p, as) => api(`/api/polls/${p.id}`, { as });

describe('poll tabs', () => {
  it('stores the switched-off tabs on create and on edit, in a fixed order', async () => {
    const olga = await signIn(undefined, 'Olga');
    const p = await makePoll(olga, { tabsOff: ['docs', 'costs'] });
    expect((await getPoll(p, olga)).data.poll.tabsOff).toEqual(['costs', 'docs']);
    const r = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: olga, body: { tabsOff: ['lists', 'meetings'] } });
    expect(r.status).toBe(200);
    expect((await getPoll(p, olga)).data.poll.tabsOff).toEqual(['meetings', 'lists']); // Lists has its own switch
    await api(`/api/polls/${p.id}`, { method: 'PATCH', as: olga, body: { tabsOff: [] } });
    expect((await getPoll(p, olga)).data.poll.tabsOff).toEqual([]);
  });

  it('keeps all tabs on when tabsOff is not sent, and refuses unknown tabs', async () => {
    const olga = await signIn(undefined, 'Olga');
    const p = await makePoll(olga);
    expect((await getPoll(p, olga)).data.poll.tabsOff).toEqual([]);
    const bad = await api(`/api/polls/${p.id}`, { method: 'PATCH', as: olga, body: { tabsOff: ['settings'] } });
    expect(bad.status).toBe(400);
  });

  it('tells others when someone else added a doc or a cost, not the one who added it', async () => {
    const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben');
    const p = await makePoll(olga);
    await answerAs(olga, p, allDays(p)); await answerAs(ben, p, allDays(p));
    expect((await api(`/api/polls/${p.id}/notes`, { method: 'POST', as: olga, body: { title: 'Agenda', body: 'x' } })).status).toBe(201);
    const people = (await api(`/api/polls/${p.id}/costs`, { as: olga })).data.people, O = people.find((x) => x.name === 'Olga').id;
    expect((await api(`/api/polls/${p.id}/costs`, { method: 'POST', as: olga, body: { title: 'Food', amount: 1000, currency: 'EUR', paidBy: O, mode: 'equal', split: people.map((x) => ({ p: x.id })) } })).status).toBe(201);
    const mine = (await getPoll(p, olga)).data, theirs = (await getPoll(p, ben)).data;
    expect(mine.notes.last).toBeNull(); expect(mine.costs.last).toBeNull();
    expect(theirs.notes.last).toBeTruthy(); expect(theirs.costs.last).toBeTruthy();
  });

  it('does not reveal when costs were added in a poll that hides answers', async () => {
    const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben');
    const p = await makePoll(olga, { hideResults: true });
    await answerAs(ben, p, allDays(p));
    expect((await getPoll(p, ben)).data.costs).not.toHaveProperty('last');
  });
});
