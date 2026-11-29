// Roles and capabilities: see ‹ edit ‹ manage ‹ own (docs/features/accounts-and-roles.md).
import { describe, expect, it } from 'vitest';
import { allDays, answerAs, answerAsGuest, api, makePoll, signIn } from './helpers.js';

async function pollWithMember(role) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner);
  const member = await signIn(undefined, 'Member');
  await answerAs(member, p, allDays(p));
  const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
  const pid = (people.data.participants || people.data).find((x) => x.name === 'Member').id;
  if (role) {
    const r = await api(`/api/polls/${p.id}/participants/${pid}/role`, { method: 'PUT', as: owner, body: { role } });
    expect(r.status).toBe(200);
  }
  return { owner, p, member, pid };
}

describe('roles', () => {
  it('gives a plain participant no organiser rights', async () => {
    const { p, member } = await pollWithMember(null);
    const g = await api(`/api/polls/${p.id}`, { as: member });
    expect(g.data.can).toMatchObject({ edit: false, manage: false, own: false });
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: member, body: { title: 'Mine now' } })).status).toBe(403);
  });

  it('lets an editor edit rounds but not settings, people or deletion', async () => {
    const { p, member } = await pollWithMember('editor');
    const g = await api(`/api/polls/${p.id}`, { as: member });
    expect(g.data.role).toBe('editor');
    expect(g.data.can).toMatchObject({ see: true, edit: true, manage: false, own: false });

    expect((await api(`/api/polls/${p.id}/instances/${p.instance.id}`, { method: 'PATCH', as: member, body: { note: 'Bring snacks' } })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: member, body: { title: 'Renamed' } })).status).toBe(403);
    expect((await api(`/api/polls/${p.id}`, { method: 'DELETE', as: member })).status).toBe(403);
  });

  it('lets an admin manage settings but not delete the poll or hand out roles', async () => {
    const { p, member, pid } = await pollWithMember('admin');
    expect((await api(`/api/polls/${p.id}`, { method: 'PATCH', as: member, body: { title: 'Renamed' } })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`, { method: 'DELETE', as: member })).status).toBe(403);
    expect((await api(`/api/polls/${p.id}/participants/${pid}/role`, { method: 'PUT', as: member, body: { role: 'editor' } })).status).toBe(403);
  });

  it('only gives roles to people who answered with an account', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    await answerAsGuest(p, 'Guest', allDays(p));
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const pid = (people.data.participants || people.data).find((x) => x.name === 'Guest').id;
    expect((await api(`/api/polls/${p.id}/participants/${pid}/role`, { method: 'PUT', as: owner, body: { role: 'admin' } })).status).toBe(400);
  });

  it('lets the owner delete the poll', async () => {
    const { owner, p } = await pollWithMember(null);
    expect((await api(`/api/polls/${p.id}`, { method: 'DELETE', as: owner })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}`, { as: owner })).status).toBe(404);
  });
});

describe('invited-only polls', () => {
  it('turns away guests and uninvited accounts, but not the owner', async () => {
    const owner = await signIn();
    const p = await makePoll(owner, { invitedOnly: true });
    expect(p.poll.invitedOnly).toBe(true);
    expect((await answerAsGuest(p, 'Gus', allDays(p))).status).toBe(403);
    expect((await answerAs(await signIn(), p, allDays(p))).status).toBe(403);
    expect((await answerAs(owner, p, allDays(p))).status).toBe(201);
  });
});
