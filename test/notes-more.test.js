// Docs tab writing tools: version history, comments on a note's text, emailing a note (docs/features/notes.md, src/notes-more.js).
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { lineDiff } from '../src/notes-more.js';
import { ORIGIN, allDays, answerAs, answerAsGuest, api, makePoll, setCode, signIn } from './helpers.js';

async function setup(role) {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner);
  const member = await signIn(undefined, 'Member');
  await answerAs(member, p, allDays(p));
  if (role) {
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const pid = (people.data.participants || people.data).find((x) => x.name === 'Member').id;
    expect((await api(`/api/polls/${p.id}/participants/${pid}/role`, { method: 'PUT', as: owner, body: { role } })).status).toBe(200);
  }
  const note = (await api(`/api/polls/${p.id}/notes`, { method: 'POST', as: owner, body: { title: 'Plan', body: 'one\ntwo' } })).data.note;
  return { owner, member, p, note, url: `/api/polls/${p.id}/notes/${note.id}` };
}
const save = async (x, as, body, extra = {}) => {
  const cur = (await api(x.url.replace(/\/[^/]+$/, ''), { as })).data.notes.find((n) => n.id === x.note.id);
  return api(x.url, { method: 'PUT', as, body: { title: cur.title, body, base: cur.at, ...extra } });
};
const versions = (x, as) => api(x.url + '/versions', { as });
const age = (x, min) => env.DB.prepare('UPDATE poll_notes SET updated_at = ? WHERE id = ?').bind(new Date(Date.now() - min * 60000).toISOString(), x.note.id).run();

describe('lineDiff', () => {
  it('counts added and removed lines, not blank or moved ones', () => {
    expect(lineDiff('a\nb\n\nc', 'c\na\nd')).toEqual({ adds: 1, dels: 1 });
    expect(lineDiff('', 'x\ny')).toEqual({ adds: 2, dels: 0 });
  });
});

describe('note versions', () => {
  it('keeps the old text when someone else saves, or after 10 minutes, or when asked', async () => {
    const x = await setup('editor');
    expect((await save(x, x.owner, 'one\ntwo\nthree')).status).toBe(200); // same person, right away: no version
    expect((await versions(x, x.owner)).data.versions).toEqual([]);
    expect((await save(x, x.member, 'one\nthree')).status).toBe(200); // someone else: the owner's text is kept
    let v = (await versions(x, x.owner)).data;
    expect(v.versions).toHaveLength(1);
    expect(v.versions[0]).toMatchObject({ by: 'Owner', title: 'Plan', adds: 3, dels: 0 });
    expect(v.cur).toEqual({ adds: 0, dels: 1 });
    await age(x, 11);
    await save(x, x.member, 'one\nthree\nfour'); // the same person, but more than 10 minutes later
    await save(x, x.member, 'one\nfour', { snap: true }); // a restore
    v = (await versions(x, x.owner)).data.versions;
    expect(v.map((r) => r.by)).toEqual(['Member', 'Member', 'Owner']);
    const one = await api(`${x.url}/versions/${v[2].id}`, { as: x.member });
    expect(one.data.version).toMatchObject({ title: 'Plan', body: 'one\ntwo\nthree', by: 'Owner' });
    expect((await api(`${x.url}/versions/999999`, { as: x.owner })).status).toBe(404);
  });

  it('keeps 30 and shows them only to editors', async () => {
    const x = await setup(null);
    for (let i = 0; i < 33; i++) await save(x, x.owner, 'text ' + i, { snap: true });
    expect((await versions(x, x.owner)).data.versions).toHaveLength(30);
    expect((await versions(x, x.member)).status).toBe(403);
    expect((await api(x.url + '/versions')).status).toBe(403);
  });
});

describe('note comments', () => {
  it('lets participants comment, reply and resolve; guests read', async () => {
    const x = await setup(null);
    const c = await api(x.url + '/comments', { method: 'POST', as: x.member, body: { quote: 'two', body: 'Why two?' } });
    expect(c.status).toBe(201);
    expect(c.data.comment).toMatchObject({ by: 'Member', mine: true, quote: 'two', body: 'Why two?', resolved: false });
    const r = await api(x.url + '/comments', { method: 'POST', as: x.owner, body: { parent: c.data.comment.id, body: 'Because.' } });
    expect(r.data.comment).toMatchObject({ parent: c.data.comment.id, quote: '' });
    expect((await api(x.url + '/comments', { method: 'POST', as: x.owner, body: { parent: r.data.comment.id, body: 'deep' } })).status).toBe(400);
    expect((await api(x.url + '/comments', { method: 'POST', as: x.owner, body: { body: '  ' } })).status).toBe(400);
    expect((await api(x.url + '/comments', { method: 'POST', as: x.owner, body: { body: 'x'.repeat(2001) } })).status).toBe(400);

    const notes = await api(`/api/polls/${x.p.id}/notes`, { as: x.member });
    expect(notes.data.notes[0].cmts).toBe(1);

    const g = await api(x.url + '/comments');
    expect(g.status).toBe(200);
    expect(g.data.can).toEqual({ write: false, resolve: false, del: false });
    expect(g.data.comments.map((m) => m.body)).toEqual(['Why two?', 'Because.']);
    expect((await api(x.url + '/comments', { method: 'POST', body: { body: 'hi' } })).status).toBe(401);
    expect((await api(x.url + '/comments', { as: x.owner })).data.can).toEqual({ write: true, resolve: true, del: true });

    // Resolve: the author or an editor. Another participant can't.
    const other = await signIn(undefined, 'Other');
    await answerAs(other, x.p, allDays(x.p));
    expect((await api(`${x.url}/comments/${c.data.comment.id}`, { method: 'PATCH', as: other, body: { resolved: true } })).status).toBe(403);
    expect((await api(`${x.url}/comments/${c.data.comment.id}`, { method: 'PATCH', as: x.member, body: { resolved: true } })).status).toBe(200);
    expect((await api(`/api/polls/${x.p.id}/notes`, { as: x.member })).data.notes[0].cmts).toBe(0);
    // Delete: the author or a manager; replies go with the thread.
    expect((await api(`${x.url}/comments/${c.data.comment.id}`, { method: 'DELETE', as: other })).status).toBe(403);
    expect((await api(`${x.url}/comments/${c.data.comment.id}`, { method: 'DELETE', as: x.owner })).status).toBe(200);
    expect((await api(x.url + '/comments', { as: x.owner })).data.comments).toEqual([]);
  });

  it('keeps invited-only polls to invited people', async () => {
    const owner = await signIn(undefined, 'Owner');
    const p = await makePoll(owner, { invitedOnly: true });
    const n = (await api(`/api/polls/${p.id}/notes`, { method: 'POST', as: owner, body: { title: 'Plan', body: 'x' } })).data.note;
    const stranger = await signIn(undefined, 'Stranger');
    const r = await api(`/api/polls/${p.id}/notes/${n.id}/comments`, { method: 'POST', as: stranger, body: { body: 'hi' } });
    expect(r.status).toBe(403);
  });
});

describe('note data', () => {
  it('goes with the note and the poll, is exported, and is unlinked or deleted with the account', async () => {
    const x = await setup('editor');
    await save(x, x.member, 'changed');
    await api(x.url + '/comments', { method: 'POST', as: x.member, body: { quote: 'one', body: 'Mine' } });
    const ex = await api('/api/me/export', { as: x.member });
    expect(ex.data.note_comments.map((r) => r.body)).toEqual(['Mine']);
    await save(x, x.owner, 'again'); // keeps the member's text as a version
    await api('/api/me/delete', { method: 'POST', as: x.member });
    const code = await setCode('delete:' + x.member.id);
    expect((await api('/api/me/delete/verify', { method: 'POST', as: x.member, body: { code } })).status).toBe(200);
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM note_comments WHERE note_id = ?').bind(x.note.id).first('n')).toBe(0);
    const v = await env.DB.prepare('SELECT user_id FROM note_versions WHERE note_id = ? ORDER BY id DESC').bind(x.note.id).first();
    expect(v.user_id).toBeNull();

    await api(x.url + '/comments', { method: 'POST', as: x.owner, body: { body: 'x' } });
    expect((await api(x.url, { method: 'DELETE', as: x.owner })).status).toBe(200);
    for (const t of ['note_versions', 'note_comments']) expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE note_id = ?`).bind(x.note.id).first('n')).toBe(0);

    const y = await setup('editor');
    await save(y, y.member, 'b');
    await api(y.url + '/comments', { method: 'POST', as: y.owner, body: { body: 'x' } });
    expect((await api(`/api/polls/${y.p.id}`, { method: 'DELETE', as: y.owner })).status).toBe(200);
    for (const t of ['note_versions', 'note_comments']) expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE poll_id = ?`).bind(y.p.id).first('n')).toBe(0);
  });
});

// Email: through the real route with email switched on; Resend calls are caught by a fetch spy.
async function sendAs(path, as) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { origin: ORIGIN, 'x-lang': 'en', cookie: as.cookie, 'content-type': 'application/json' }, body: '{}' }),
    { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
afterEach(() => vi.restoreAllMocks());

describe('email a note', () => {
  it('sends it to everyone with an address; managers only', async () => {
    const x = await setup('editor');
    await answerAsGuest(x.p, 'Gina', allDays(x.p), { email: 'gina@example.com' });
    const mails = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
      if (String(url).includes('/emails')) { mails.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'x' })); }
      throw new Error('unexpected fetch ' + url);
    });
    expect((await sendAs(x.url + '/send', x.member)).status).toBe(403); // an editor can't
    const r = await sendAs(x.url + '/send', x.owner);
    expect(r.status).toBe(200);
    expect(r.data.sent).toBe(2);
    const all = mails.flat();
    const to = all.flatMap((m) => [].concat(m.to, m.bcc || []));
    expect(to).toEqual(expect.arrayContaining(['gina@example.com', x.member.email.toLowerCase()]));
    expect(all[0].subject).toContain('Plan');
    expect(all[0].text).toContain('one\ntwo');
    expect(all[0].text).toContain(`doc=${x.note.id}`);
  });
});

describe('note templates', () => {
  it('are saved as presets with scope note, one note each', async () => {
    const me = await signIn();
    const ok = await api('/api/me/presets', { method: 'POST', as: me, body: { name: 'Standup', icon: '📄', data: { scope: 'note', notes: [{ title: 'Standup', body: '## Yesterday' }] } } });
    expect(ok.status).toBe(201);
    const list = (await api('/api/me/presets', { as: me })).data.presets;
    expect(list.find((x) => x.name === 'Standup').data).toEqual({ scope: 'note', notes: [{ title: 'Standup', body: '## Yesterday' }] });
    expect((await api('/api/me/presets', { method: 'POST', as: me, body: { name: 'Two', data: { scope: 'note', notes: [] } } })).status).toBe(400);
  });
});
