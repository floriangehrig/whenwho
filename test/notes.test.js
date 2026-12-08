// Docs tab: Markdown notes per poll, and file uploads (off unless FILES + UPLOADS = 'on'). docs/features/notes.md
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker.js';
import { ORIGIN, allDays, answerAs, api, makePoll, setCode, signIn } from './helpers.js';

async function pollWithMember(role) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner);
  const member = await signIn(undefined, 'Member');
  await answerAs(member, p, allDays(p));
  if (role) {
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const pid = (people.data.participants || people.data).find((x) => x.name === 'Member').id;
    expect((await api(`/api/polls/${p.id}/participants/${pid}/role`, { method: 'PUT', as: owner, body: { role } })).status).toBe(200);
  }
  return { owner, p, member };
}
const addNote = (p, as, body = { title: 'Agenda', body: '# Plan\n- one' }) => api(`/api/polls/${p.id}/notes`, { method: 'POST', as, body });

describe('notes', () => {
  it('lets the owner create, edit, reorder and delete notes', async () => {
    const owner = await signIn(undefined, 'Olga');
    const p = await makePoll(owner);
    const a = await addNote(p, owner);
    expect(a.status).toBe(201);
    expect(a.data.note).toMatchObject({ title: 'Agenda', body: '# Plan\n- one', by: 'Olga' });
    const b = await addNote(p, owner, { title: 'Minutes', body: '' });
    expect((await api(`/api/polls/${p.id}`, { as: owner })).data.notes).toEqual({ n: 2, can: true, last: null });

    const e = await api(`/api/polls/${p.id}/notes/${a.data.note.id}`, { method: 'PUT', as: owner, body: { title: 'Agenda v2', body: 'new', base: a.data.note.at } });
    expect(e.status).toBe(200);
    expect(e.data.note).toMatchObject({ title: 'Agenda v2', body: 'new' });

    expect((await api(`/api/polls/${p.id}/notes/order`, { method: 'PUT', as: owner, body: { ids: [b.data.note.id, a.data.note.id] } })).status).toBe(200);
    const l = await api(`/api/polls/${p.id}/notes`, { as: owner });
    expect(l.data.can).toBe(true);
    expect(l.data.notes.map((n) => n.title)).toEqual(['Minutes', 'Agenda v2']);
    expect(l.data.files).toBeUndefined();

    expect((await api(`/api/polls/${p.id}/notes/${b.data.note.id}`, { method: 'DELETE', as: owner })).status).toBe(200);
    expect((await api(`/api/polls/${p.id}/notes`, { as: owner })).data.notes).toHaveLength(1);
  });

  it('lets editors write, but not viewers, participants or guests', async () => {
    const ed = await pollWithMember('editor');
    expect((await addNote(ed.p, ed.member)).status).toBe(201);

    const vw = await pollWithMember('viewer');
    const n = await addNote(vw.p, vw.owner);
    expect((await addNote(vw.p, vw.member)).status).toBe(403);
    expect((await api(`/api/polls/${vw.p.id}/notes/${n.data.note.id}`, { method: 'PUT', as: vw.member, body: { title: 'x', force: true } })).status).toBe(403);
    expect((await api(`/api/polls/${vw.p.id}/notes/${n.data.note.id}`, { method: 'DELETE', as: vw.member })).status).toBe(403);

    const pl = await pollWithMember(null);
    await addNote(pl.p, pl.owner);
    expect((await addNote(pl.p, pl.member)).status).toBe(403);
    const r = await api(`/api/polls/${pl.p.id}/notes`, { as: pl.member });
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ can: false, notes: [{ title: 'Agenda' }] });
    expect((await addNote(pl.p, null)).status).toBe(401);
  });

  it('lets guests read, behind the poll password', async () => {
    const owner = await signIn();
    const p = await makePoll(owner, { password: 'open sesame' });
    await addNote(p, owner);
    expect((await api(`/api/polls/${p.id}/notes`)).status).toBe(401);
    const r = await api(`/api/polls/${p.id}/notes`, { headers: { 'x-poll-password': 'open sesame' } });
    expect(r.status).toBe(200);
    expect(r.data.notes[0].title).toBe('Agenda');
    const g = await api(`/api/polls/${p.id}`, { headers: { 'x-poll-password': 'open sesame' } });
    expect(g.data.notes).toMatchObject({ n: 1, can: false }); expect(g.data.notes.last).toBeTruthy(); // added by someone else: the guest gets a "new" dot
  });

  it('checks title, text length and the number of notes', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    expect((await addNote(p, owner, { title: '', body: 'x' })).status).toBe(400);
    expect((await addNote(p, owner, { title: 'x'.repeat(121) })).status).toBe(400);
    expect((await addNote(p, owner, { title: 'Long', body: 'x'.repeat(50_001) })).status).toBe(400);
    expect((await addNote(p, owner, { title: 'Max', body: 'x'.repeat(50_000) })).status).toBe(201);
    await env.DB.batch(Array.from({ length: 49 }, (_, i) => env.DB.prepare(
      "INSERT INTO poll_notes (id, poll_id, title, created_at, updated_at) VALUES (?, ?, 'n', '2026-01-01', '2026-01-01')").bind('fill' + String(i).padStart(4, '0'), p.id)));
    expect((await addNote(p, owner)).status).toBe(400);
  });

  it('answers 409 when someone else saved meanwhile, unless forced', async () => {
    const { owner, p, member } = await pollWithMember('editor');
    const n = (await addNote(p, owner)).data.note;
    expect((await api(`/api/polls/${p.id}/notes/${n.id}`, { method: 'PUT', as: member, body: { title: 'Theirs', base: n.at } })).status).toBe(200);
    const late = await api(`/api/polls/${p.id}/notes/${n.id}`, { method: 'PUT', as: owner, body: { title: 'Mine', base: n.at } });
    expect(late.status).toBe(409);
    expect(late.data.by).toBe('Member');
    const f = await api(`/api/polls/${p.id}/notes/${n.id}`, { method: 'PUT', as: owner, body: { title: 'Mine', base: n.at, force: true } });
    expect(f.status).toBe(200);
    expect(f.data.note.title).toBe('Mine');
  });

  it('goes with the poll, is exported and loses the author when the account is deleted', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    await addNote(p, owner);
    expect((await api(`/api/polls/${p.id}`, { method: 'DELETE', as: owner })).status).toBe(200);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM poll_notes WHERE poll_id = ?').bind(p.id).first('n')).toBe(0);

    const ed = await pollWithMember('editor');
    const n = (await addNote(ed.p, ed.member, { title: 'Directions', body: 'Bus 7' })).data.note;
    const x = await api('/api/me/export', { as: ed.member });
    expect(x.data.poll_notes.map((r) => r.title)).toContain('Directions');
    await api('/api/me/delete', { method: 'POST', as: ed.member });
    const code = await setCode('delete:' + ed.member.id);
    expect((await api('/api/me/delete/verify', { method: 'POST', as: ed.member, body: { code } })).status).toBe(200);
    const row = await env.DB.prepare('SELECT * FROM poll_notes WHERE id = ?').bind(n.id).first();
    expect(row).toMatchObject({ title: 'Directions', created_by: null, updated_by: null });
  });
});

// Calls the Worker with UPLOADS = 'on' (the FILES bucket is bound in vitest.config.mjs).
async function callOn(path, { method = 'GET', as = null, headers = {}, body } = {}) {
  const h = { origin: ORIGIN, 'x-lang': 'en', ...headers };
  if (as) h.cookie = as.cookie;
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: h, body }), { ...env, UPLOADS: 'on' }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
const MB = 1024 * 1024;
const upload = (p, as, size, type = 'application/pdf', name = 'plan.pdf') =>
  callOn(`/api/polls/${p.id}/files`, { method: 'POST', as, headers: { 'content-type': type, 'x-file-name': encodeURIComponent(name) }, body: new Uint8Array(size) });

describe('file uploads', () => {
  it('are off by default', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    expect((await api('/api/config')).data.uploads).toMatchObject({ on: false, perPoll: 25 * MB, perFile: 5 * MB });
    const r = await api(`/api/polls/${p.id}/files`, { method: 'POST', as: owner, headers: { 'content-type': 'application/pdf' } });
    expect(r.status).toBe(404);
    expect(r.data.error).toBe('File uploads are off');
    expect((await api(`/api/polls/${p.id}/files/abcdefgh`, { as: owner })).status).toBe(404);
  });

  it('upload, download and delete when switched on, within the limits', async () => {
    const owner = await signIn();
    const p = await makePoll(owner);
    const r = await upload(p, owner, 1000, 'application/pdf', 'Plan "A".pdf');
    expect(r.status).toBe(201);
    const { file } = await r.json();
    expect(file).toMatchObject({ name: 'Plan A.pdf', size: 1000, type: 'application/pdf' });

    const g = await callOn(file.url); // guests may read
    expect(g.status).toBe(200);
    expect(g.headers.get('x-content-type-options')).toBe('nosniff');
    expect(g.headers.get('content-security-policy')).toContain('sandbox');
    expect(g.headers.get('content-disposition')).toMatch(/^attachment/);
    expect((await g.arrayBuffer()).byteLength).toBe(1000);

    expect((await upload(p, owner, 10, 'text/html', 'x.html')).status).toBe(415);
    expect((await upload(p, owner, 5 * MB + 1)).status).toBe(413);
    for (let i = 0; i < 4; i++) expect((await upload(p, owner, 5 * MB)).status).toBe(201); // 20 MB + 1000 bytes
    expect((await upload(p, owner, 5 * MB)).status).toBe(413); // over 25 MB for the poll
    expect((await upload(p, null, 10)).status).toBe(401);

    const l = await callOn(`/api/polls/${p.id}/notes`, { as: owner });
    const info = (await l.json()).files;
    expect(info.list).toHaveLength(5);
    expect(info.max).toBe(25 * MB);

    expect((await callOn(file.url, { method: 'DELETE', as: owner })).status).toBe(200);
    expect((await callOn(file.url)).status).toBe(404);
    expect(await env.FILES.get(`polls/${p.id}/${file.id}`)).toBeNull();

    // Deleting the poll removes the objects too.
    expect((await callOn(`/api/polls/${p.id}`, { method: 'DELETE', as: owner })).status).toBe(200);
    expect((await env.FILES.list({ prefix: `polls/${p.id}/` })).objects).toHaveLength(0);
  });

  it('only lets editors upload, and the uploader or a manager delete', async () => {
    const { owner, p, member } = await pollWithMember('editor');
    const r = await upload(p, member, 10, 'image/png', 'a.png');
    expect(r.status).toBe(201);
    const { file } = await r.json();
    expect((await callOn(file.url)).headers.get('content-disposition')).toMatch(/^inline/);
    const pl = await pollWithMember(null);
    expect((await upload(pl.p, pl.member, 10)).status).toBe(403);
    expect((await callOn(file.url, { method: 'DELETE', as: owner })).status).toBe(200);
  });
});

// Presets carry note templates (docs/features/presets.md): saved with the preset, created with the poll.
describe('note templates in presets', () => {
  const notes = [{ title: 'Agenda', body: '## Topics\n1. News' }, { title: 'Packing list', body: '- [ ] Tent' }];
  it('creates the notes with the poll, in order', async () => {
    const owner = await signIn(undefined, 'Olga');
    const p = await makePoll(owner, { notes });
    expect(p.notes).toEqual({ n: 2, can: true, last: null });
    const l = await api(`/api/polls/${p.id}/notes`, { as: owner });
    expect(l.data.notes.map((n) => [n.title, n.body, n.by])).toEqual([['Agenda', '## Topics\n1. News', 'Olga'], ['Packing list', '- [ ] Tent', 'Olga']]);
  });
  it('checks them on create: no poll is made from bad notes', async () => {
    const owner = await signIn();
    const bad = async (n) => (await api('/api/polls', { method: 'POST', as: owner, body: { title: 'x', kind: 'single', startDate: '2030-01-01', endDate: '2030-01-02', notes: n } })).status;
    expect(await bad([{ title: '', body: 'x' }])).toBe(400);
    expect(await bad('nope')).toBe(400);
    expect(await bad(Array.from({ length: 11 }, (_, i) => ({ title: 'N' + i })))).toBe(400);
    expect((await api('/api/me/polls', { as: owner })).data.polls).toHaveLength(0);
  });
  it('keeps them in a saved preset, with a to-do list', async () => {
    const owner = await signIn();
    const questions = [{ type: 'signup', label: 'Who brings what?', add: true, options: [{ label: 'Tent', slots: 2 }, { label: 'Stove' }] }];
    const s = await api('/api/me/presets', { method: 'POST', as: owner, body: { name: 'Camp', data: { title: 'Camp', kind: 'single', days: 3, questions, notes } } });
    expect(s.status).toBe(201);
    const pr = (await api('/api/me/presets', { as: owner })).data.presets.find((x) => x.name === 'Camp');
    expect(pr.data.notes).toEqual(notes);
    expect(pr.data.questions[0]).toMatchObject({ type: 'signup', options: [{ label: 'Tent', slots: 2 }, { label: 'Stove' }] });
    expect((await api('/api/me/presets', { method: 'POST', as: owner, body: { name: 'Bad', data: { title: 'x', notes: [{ title: 'x'.repeat(121) }] } } })).status).toBe(400);
  });
});
