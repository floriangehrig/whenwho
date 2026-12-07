// Docs tab writing tools in the Worker: version history, comments on a note's text, emailing a note (docs/features/notes.md).
// Worker helpers come in as `h` (NOTE_HELPERS in worker.js); notes.js hands over its own access checks.

export const VERSIONS_KEEP = 30, VERSION_GAP_MS = 10 * 60_000;
export const COMMENTS_PER_NOTE = 300, QUOTE_MAX = 300, COMMENT_MAX = 2000;
const CID_RE = /^[A-Za-z0-9]{6,24}$/, VID_RE = /^\d{1,15}$/;

// Lines added / removed from text a to text b, as multisets (blank lines and moved lines don't count).
export function lineDiff(a, b) {
  const seen = new Map(), lines = (s) => String(s || '').split('\n').filter((l) => l.trim());
  for (const l of lines(a)) seen.set(l, (seen.get(l) || 0) + 1);
  let adds = 0, dels = 0;
  for (const l of lines(b)) { const n = seen.get(l) || 0; if (n) seen.set(l, n - 1); else adds++; }
  for (const n of seen.values()) dels += n;
  return { adds, dels };
}

// Before note `old` is overwritten by `userId`: keep its text as a version when someone else wrote it, when it is older
// than VERSION_GAP_MS, or when asked (`snap`, a restore). Returns statements for the same batch as the update.
export async function versionStmts(env, old, userId, snap, at) {
  if (!snap && old.updated_by === userId && Date.parse(at) - Date.parse(old.updated_at) < VERSION_GAP_MS) return [];
  const prev = await env.DB.prepare('SELECT title, body FROM note_versions WHERE note_id = ? ORDER BY id DESC LIMIT 1').bind(old.id).first();
  if (prev && prev.body === old.body && prev.title === old.title) return [];
  const d = lineDiff(prev ? prev.body : '', old.body);
  return [
    env.DB.prepare('INSERT INTO note_versions (note_id, poll_id, title, body, user_id, at, adds, dels) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(old.id, old.poll_id, old.title, old.body, old.updated_by, old.updated_at, d.adds, d.dels),
    env.DB.prepare(`DELETE FROM note_versions WHERE note_id = ?1 AND id NOT IN
      (SELECT id FROM note_versions WHERE note_id = ?1 ORDER BY id DESC LIMIT ${VERSIONS_KEEP})`).bind(old.id),
  ];
}
// Everything of one note in these tables (the note is being deleted).
export const noteExtrasDeleteStmts = (env, pollId, nid) => ['note_versions', 'note_comments']
  .map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE note_id = ? AND poll_id = ?`).bind(nid, pollId));

// GET …/notes/:nid/versions (editors)
async function listVersions(env, poll, note) {
  const { results } = await env.DB.prepare(`SELECT v.id, v.at, v.title, v.adds, v.dels, u.name AS by_name FROM note_versions v
    LEFT JOIN users u ON u.id = v.user_id WHERE v.note_id = ? AND v.poll_id = ? ORDER BY v.id DESC`).bind(note.id, poll.id).all();
  const last = await env.DB.prepare('SELECT body FROM note_versions WHERE note_id = ? ORDER BY id DESC LIMIT 1').bind(note.id).first();
  return {
    versions: results.map((v) => ({ id: v.id, at: v.at, by: v.by_name || '', title: v.title, adds: v.adds, dels: v.dels })),
    cur: lineDiff(last ? last.body : '', note.body),
  };
}
async function getVersion(env, poll, note, vid, h) {
  const v = VID_RE.test(vid || '') && await env.DB.prepare(`SELECT v.*, u.name AS by_name FROM note_versions v LEFT JOIN users u ON u.id = v.user_id
    WHERE v.id = ? AND v.note_id = ? AND v.poll_id = ?`).bind(Number(vid), note.id, poll.id).first();
  if (!v) throw new h.HttpError(404, 'Version not found');
  return { version: { id: v.id, at: v.at, by: v.by_name || '', title: v.title, body: v.body } };
}

// ---------- comments ----------
// Writing needs an account that may take part in the poll (the invited-only rule of the chat, whether or not the chat is on).
const mayComment = async (env, poll, user, h) => !!user && h.chatAllowed(env, { ...poll, allow_comments: 1 }, user);
const commentOut = (c, user) => ({ id: c.id, parent: c.parent_id || null, by: c.by_name || '', mine: !!user && c.user_id === user.id,
  quote: c.quote, body: c.body, at: c.created_at, resolved: !!c.resolved_at });
async function loadComment(env, note, cid, h) {
  const c = CID_RE.test(cid || '') && await env.DB.prepare('SELECT * FROM note_comments WHERE id = ? AND note_id = ? AND poll_id = ?').bind(cid, note.id, note.poll_id).first();
  if (!c) throw new h.HttpError(404, 'Comment not found');
  return c;
}
async function listComments(env, request, poll, note, h) {
  const user = h.userOf(request);
  const { results } = await env.DB.prepare(`SELECT c.*, u.name AS by_name FROM note_comments c LEFT JOIN users u ON u.id = c.user_id
    WHERE c.note_id = ? AND c.poll_id = ? ORDER BY c.created_at`).bind(note.id, poll.id).all();
  const edit = !!user && await h.isAdmin(request, env, poll, 'edit'), manage = edit && await h.isAdmin(request, env, poll, 'manage');
  return { comments: results.map((c) => commentOut(c, user)), can: { write: await mayComment(env, poll, user, h), resolve: edit, del: manage } };
}
async function addComment(env, request, poll, note, h) {
  const user = h.requireUser(request);
  if (!(await mayComment(env, poll, user, h))) throw new h.HttpError(403, 'Only invited people can comment');
  const b = await h.body(request);
  const text = h.str(b.body, COMMENT_MAX, 'Comment', true).trim();
  if (!text) throw new h.HttpError(400, 'Write a comment');
  let quote = h.str(b.quote, QUOTE_MAX, 'Quote').replace(/\s+/g, ' ').trim(), parent = null;
  if (b.parent) {
    const p = await loadComment(env, note, String(b.parent), h);
    if (p.parent_id) throw new h.HttpError(400, 'Reply to the first comment of a thread');
    parent = p.id; quote = '';
  }
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM note_comments WHERE note_id = ?').bind(note.id).first('n');
  if (n >= COMMENTS_PER_NOTE) throw new h.HttpError(400, `A note can have at most ${COMMENTS_PER_NOTE} comments`);
  const id = h.randomId(12), at = h.now();
  await env.DB.prepare('INSERT INTO note_comments (id, note_id, poll_id, parent_id, user_id, quote, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, note.id, poll.id, parent, user.id, quote, text, at).run();
  return { comment: commentOut({ id, parent_id: parent, by_name: user.name || '', user_id: user.id, quote, body: text, created_at: at }, user) };
}
async function patchComment(env, request, poll, note, cid, h) {
  const user = h.requireUser(request), c = await loadComment(env, note, cid, h), b = await h.body(request);
  if (c.parent_id) throw new h.HttpError(400, 'Only a thread can be resolved');
  if (c.user_id !== user.id) await h.requireAdmin(request, env, poll, 'edit');
  if (typeof b.resolved !== 'boolean') throw new h.HttpError(400, 'Invalid change');
  await env.DB.prepare('UPDATE note_comments SET resolved_at = ?, resolved_by = ? WHERE id = ?').bind(b.resolved ? h.now() : null, b.resolved ? user.id : null, c.id).run();
  return { ok: true };
}
async function deleteComment(env, request, poll, note, cid, h) {
  const user = h.requireUser(request), c = await loadComment(env, note, cid, h);
  if (c.user_id !== user.id) await h.requireAdmin(request, env, poll, 'manage');
  await env.DB.prepare('DELETE FROM note_comments WHERE (id = ?1 OR parent_id = ?1) AND note_id = ?2').bind(c.id, note.id).run();
  return { ok: true };
}

// ---------- email a note to everyone in the poll ----------
async function sendNote(env, request, url, poll, note, h) {
  const user = h.requireUser(request);
  await h.requireAdmin(request, env, poll, 'manage');
  if (!h.emailEnabled(env)) throw new h.HttpError(400, 'Email isn’t set up for this site');
  const inst = await h.latestInstance(env, poll.id), me = String(user.email || '').toLowerCase();
  const to = [...new Set((await h.participantRows(env, poll.id, inst && inst.id)).map((p) => String(p.mail_to || '').toLowerCase())
    .filter((e) => h.EMAIL_RE.test(e) && e !== me))].slice(0, 200);
  if (!to.length) throw new h.HttpError(400, 'Nobody in this poll has an email address');
  const de = poll.lang === 'de', name = user.name || (de ? 'Jemand' : 'Someone');
  const link = `${h.siteUrl(env, url.origin)}/?p=${encodeURIComponent(poll.id)}&doc=${encodeURIComponent(note.id)}`;
  const text = [de ? `${name} teilt eine Notiz aus „${poll.title}“:` : `${name} shared a note from “${poll.title}”:`, '', note.title, '',
    note.body.trim() || (de ? '(Noch kein Text.)' : '(No text yet.)'), '', `${de ? 'Notiz öffnen' : 'Open the note'}: ${link}`].join('\n');
  await h.sendMail(env, poll, { to, subject: `${note.title} · ${poll.title}`, text, quota: true, fromName: name });
  return { sent: to.length };
}

// /api/polls/:id/notes/:nid/(versions|comments|send)[/:x]. `access(write)` and `note()` come from notes.js.
export async function notesMoreRoute(request, env, url, poll, note, c, d, h, ok) {
  const m = request.method;
  if (c === 'versions') {
    await h.requireAdmin(request, env, poll, 'edit');
    if (!d && m === 'GET') return ok(await listVersions(env, poll, note));
    if (d && m === 'GET') return ok(await getVersion(env, poll, note, d, h));
  }
  if (c === 'comments') {
    if (!d && m === 'GET') return ok(await listComments(env, request, poll, note, h));
    if (!d && m === 'POST') return ok(await addComment(env, request, poll, note, h), 201);
    if (d && m === 'PATCH') return ok(await patchComment(env, request, poll, note, d, h));
    if (d && m === 'DELETE') return ok(await deleteComment(env, request, poll, note, d, h));
  }
  if (c === 'send' && !d && m === 'POST') return ok(await sendNote(env, request, url, poll, note, h));
  throw new h.HttpError(404, 'Not found');
}
