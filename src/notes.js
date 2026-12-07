// Docs tab: Markdown notes per poll (a series shares them) and uploaded files (off unless an R2 bucket is bound).
// See docs/features/notes.md. Worker helpers come in as `h` from route() in worker.js; the writing tools are in notes-more.js.
import { notesMoreRoute, noteExtrasDeleteStmts, versionStmts } from './notes-more.js';

export const NOTE_TITLE_MAX = 120, NOTE_BODY_MAX = 50_000, NOTES_PER_POLL = 50;
const MB = 1024 * 1024;
export const FILE_MAX = 5 * MB;              // per file
export const POLL_FILES_MAX = 25 * MB;       // all files of one poll
export const SITE_FILES_MAX = 8 * 1024 * MB; // whole site: stays under R2's free 10 GB
const FILE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/markdown', 'text/csv'];
const NID_RE = /^[A-Za-z0-9]{6,24}$/;

// Uploads need both the bucket binding and the switch, so binding a bucket alone never turns them on.
export const filesOn = (env) => !!env.FILES && env.UPLOADS === 'on';
export const uploadsConfig = (env) => ({ on: filesOn(env), perFile: FILE_MAX, perPoll: POLL_FILES_MAX });

// Read: whoever can open the poll (organisers, or the poll password); write: cap 'edit'.
async function access(request, env, id, write, h) {
  const poll = await h.loadPoll(env, id);
  if (write) { h.requireUser(request); await h.requireAdmin(request, env, poll, 'edit'); }
  else if (!(await h.isAdmin(request, env, poll))) await h.checkPassword(env, request, poll);
  return { poll, user: h.userOf(request), can: await h.isAdmin(request, env, poll, 'edit') };
}

const noteOut = (n) => ({ id: n.id, title: n.title, body: n.body, pos: n.pos, by: n.by_name || '', at: n.updated_at });
const NOTE_SELECT = 'SELECT n.*, u.name AS by_name FROM poll_notes n LEFT JOIN users u ON u.id = n.updated_by';
const loadNote = async (env, pollId, nid) => {
  const n = NID_RE.test(nid || '') && await env.DB.prepare(`${NOTE_SELECT} WHERE n.id = ? AND n.poll_id = ?`).bind(nid, pollId).first();
  return n || null;
};

function noteFields(b, h) {
  const title = h.str(b.title, NOTE_TITLE_MAX, 'Title', true);
  if (b.body != null && typeof b.body !== 'string') throw new h.HttpError(400, 'Text must be text');
  const text = String(b.body || '').replace(/\r\n?/g, '\n');
  if (text.length > NOTE_BODY_MAX) throw new h.HttpError(400, `Text is too long (max ${NOTE_BODY_MAX} characters)`);
  return { title, body: text };
}
// Note templates in a poll preset (and POST /api/polls { notes }): [{ title, body }], created as the new poll's first notes.
export const PRESET_NOTES_MAX = 10;
export function noteTemplates(list, h) {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) throw new h.HttpError(400, 'Invalid notes');
  if (list.length > PRESET_NOTES_MAX) throw new h.HttpError(400, `Up to ${PRESET_NOTES_MAX} notes in a preset`);
  return list.map((n) => noteFields(n && typeof n === 'object' ? n : {}, h));
}
export const noteInsertStmts = (env, pollId, userId, list, at, h) => list.map((n, i) =>
  env.DB.prepare('INSERT INTO poll_notes (id, poll_id, title, body, pos, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(h.randomId(12), pollId, n.title, n.body, i, userId, userId, at, at));
// Note changes count as poll activity (retention).
const touchPoll = (env, id, at) => env.DB.prepare('UPDATE polls SET updated_at = ? WHERE id = ?').bind(at, id);

async function listNotes(request, env, id, h) {
  const { can } = await access(request, env, id, false, h);
  const { results } = await env.DB.prepare(`${NOTE_SELECT} WHERE n.poll_id = ? ORDER BY n.pos, n.created_at`).bind(id).all();
  const { results: open } = await env.DB.prepare('SELECT note_id, COUNT(*) AS n FROM note_comments WHERE poll_id = ? AND parent_id IS NULL AND resolved_at IS NULL GROUP BY note_id').bind(id).all();
  const cm = new Map(open.map((x) => [x.note_id, x.n]));
  const out = { notes: results.map((n) => ({ ...noteOut(n), cmts: cm.get(n.id) || 0 })), can };
  if (filesOn(env)) out.files = await filesInfo(env, id);
  return h.json(out);
}
async function addNote(request, env, id, h) {
  const { user } = await access(request, env, id, true, h);
  const f = noteFields(await h.body(request), h);
  const n = await env.DB.prepare('SELECT COUNT(*) AS n, COALESCE(MAX(pos), -1) AS top FROM poll_notes WHERE poll_id = ?').bind(id).first();
  if (n.n >= NOTES_PER_POLL) throw new h.HttpError(400, `A poll can have at most ${NOTES_PER_POLL} notes`);
  const nid = h.randomId(12), at = h.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO poll_notes (id, poll_id, title, body, pos, created_by, updated_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(nid, id, f.title, f.body, n.top + 1, user.id, user.id, at, at),
    touchPoll(env, id, at),
  ]);
  return h.json({ note: noteOut(await loadNote(env, id, nid)) }, 201);
}
async function editNote(request, env, id, nid, h) {
  const { user } = await access(request, env, id, true, h);
  const b = await h.body(request), f = noteFields(b, h);
  const old = await loadNote(env, id, nid);
  if (!old) throw new h.HttpError(404, 'Note not found');
  // Someone else saved since this edit started: let the page choose (reload or overwrite with force).
  if (b.force !== true && b.base !== old.updated_at) throw new h.HttpError(409, 'Someone else changed this note meanwhile', { at: old.updated_at, by: old.by_name || '' });
  const at = h.now(), changed = f.title !== old.title || f.body !== old.body;
  await env.DB.batch([
    ...(changed ? await versionStmts(env, old, user.id, b.snap === true, at) : []), // the text before, as a version (notes-more.js)
    env.DB.prepare('UPDATE poll_notes SET title = ?, body = ?, updated_by = ?, updated_at = ? WHERE id = ? AND poll_id = ?').bind(f.title, f.body, user.id, at, nid, id),
    touchPoll(env, id, at),
  ]);
  return h.json({ note: noteOut(await loadNote(env, id, nid)) });
}
async function deleteNote(request, env, id, nid, h) {
  await access(request, env, id, true, h);
  if (!(await loadNote(env, id, nid))) throw new h.HttpError(404, 'Note not found');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM poll_notes WHERE id = ? AND poll_id = ?').bind(nid, id),
    ...noteExtrasDeleteStmts(env, id, nid),
    env.DB.prepare('UPDATE poll_files SET note_id = NULL WHERE note_id = ? AND poll_id = ?').bind(nid, id),
    touchPoll(env, id, h.now()),
  ]);
  return h.json({ ok: true });
}
async function orderNotes(request, env, id, h) {
  await access(request, env, id, true, h);
  const b = await h.body(request);
  if (!Array.isArray(b.ids) || b.ids.length > NOTES_PER_POLL || !b.ids.every((x) => typeof x === 'string' && NID_RE.test(x))) throw new h.HttpError(400, 'Invalid order');
  await env.DB.batch(b.ids.map((nid, i) => env.DB.prepare('UPDATE poll_notes SET pos = ? WHERE id = ? AND poll_id = ?').bind(i, nid, id)));
  return h.json({ ok: true });
}

// ---------- files (off unless filesOn) ----------
const fileUrl = (pollId, fid) => `/api/polls/${pollId}/files/${fid}`;
const fileOut = (f) => ({ id: f.id, name: f.name, type: f.type, size: f.size, note: f.note_id || null, url: fileUrl(f.poll_id, f.id) });
async function filesInfo(env, id) {
  const { results } = await env.DB.prepare('SELECT * FROM poll_files WHERE poll_id = ? ORDER BY created_at').bind(id).all();
  return { used: results.reduce((s, f) => s + f.size, 0), max: POLL_FILES_MAX, perFile: FILE_MAX, list: results.map(fileOut) };
}
const cleanName = (s) => String(s || '').replace(/[\u0000-\u001f\u007f"\\/<>]/g, '').trim().slice(0, 120) || 'file';

async function uploadFile(request, env, url, id, h) {
  const { user } = await access(request, env, id, true, h);
  const type = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!FILE_TYPES.includes(type)) throw new h.HttpError(415, 'This kind of file can’t be uploaded');
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > FILE_MAX) throw new h.HttpError(413, `Files can be at most ${FILE_MAX / MB} MB`);
  const data = await request.arrayBuffer();
  if (!data.byteLength) throw new h.HttpError(400, 'The file is empty');
  if (data.byteLength > FILE_MAX) throw new h.HttpError(413, `Files can be at most ${FILE_MAX / MB} MB`);
  const used = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS s FROM poll_files WHERE poll_id = ?').bind(id).first('s');
  if (used + data.byteLength > POLL_FILES_MAX) throw new h.HttpError(413, `A poll can hold at most ${POLL_FILES_MAX / MB} MB of files`);
  const site = await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS s FROM poll_files').first('s');
  if (site + data.byteLength > SITE_FILES_MAX) throw new h.HttpError(507, 'File storage is full right now');
  let name = request.headers.get('x-file-name') || '';
  try { name = decodeURIComponent(name); } catch { /* keep as sent */ }
  const nid = url.searchParams.get('note');
  const note = nid ? await loadNote(env, id, nid) : null;
  const fid = h.randomId(16), key = `polls/${id}/${fid}`, at = h.now();
  await env.FILES.put(key, data, { httpMetadata: { contentType: type } });
  await env.DB.prepare('INSERT INTO poll_files (id, poll_id, note_id, user_id, name, type, size, r2_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(fid, id, note ? note.id : null, user.id, cleanName(name), type, data.byteLength, key, at).run();
  return h.json({ file: fileOut({ id: fid, poll_id: id, note_id: note ? note.id : null, name: cleanName(name), type, size: data.byteLength }) }, 201);
}
async function loadFile(env, id, fid, h) {
  const f = NID_RE.test(fid || '') && await env.DB.prepare('SELECT * FROM poll_files WHERE id = ? AND poll_id = ?').bind(fid, id).first();
  if (!f) throw new h.HttpError(404, 'File not found');
  return f;
}
async function getFile(request, env, id, fid, h) {
  await access(request, env, id, false, h);
  const f = await loadFile(env, id, fid, h);
  const obj = await env.FILES.get(f.r2_key);
  if (!obj) throw new h.HttpError(404, 'File not found');
  const inline = f.type.startsWith('image/');
  return new Response(obj.body, { headers: {
    'content-type': f.type, 'content-length': String(f.size), 'cache-control': 'private, max-age=300',
    'x-content-type-options': 'nosniff', 'content-security-policy': "sandbox; default-src 'none'",
    'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` } });
}
async function deleteFile(request, env, id, fid, h) {
  const user = h.requireUser(request);
  const poll = await h.loadPoll(env, id);
  const f = await loadFile(env, id, fid, h);
  if (f.user_id !== user.id) await h.requireAdmin(request, env, poll, 'manage');
  await env.FILES.delete(f.r2_key);
  await env.DB.prepare('DELETE FROM poll_files WHERE id = ?').bind(fid).run();
  return h.json({ ok: true });
}

// R2 objects of files about to be deleted from the database (poll deletion, retention, account deletion). Best effort.
export async function dropFileObjects(env, where, ...args) {
  if (!env.FILES) return;
  const { results } = await env.DB.prepare(`SELECT r2_key FROM poll_files WHERE ${where}`).bind(...args).all();
  for (let i = 0; i < results.length; i += 1000) await env.FILES.delete(results.slice(i, i + 1000).map((r) => r.r2_key)).catch((e) => console.error('r2 delete', e));
}

// /api/polls/:id/notes… and /api/polls/:id/files…  (a = 'notes' | 'files', b / c = the rest of the path).
export async function notesRoute(request, env, url, id, a, b, c, d, h) {
  const m = request.method;
  if (a === 'notes') {
    if (!b && m === 'GET') return listNotes(request, env, id, h);
    if (!b && m === 'POST') return addNote(request, env, id, h);
    if (b === 'order' && !c && m === 'PUT') return orderNotes(request, env, id, h);
    if (b && !c && m === 'PUT') return editNote(request, env, id, b, h);
    if (b && !c && m === 'DELETE') return deleteNote(request, env, id, b, h);
    if (b && /^(versions|comments|send)$/.test(c || '')) { // writing tools (notes-more.js): read access here, the rest there
      const { poll } = await access(request, env, id, false, h), note = await loadNote(env, id, b);
      if (!note) throw new h.HttpError(404, 'Note not found');
      return notesMoreRoute(request, env, url, poll, note, c, d, h, (x, st) => h.json(x, st));
    }
  }
  if (a === 'files') {
    if (!filesOn(env)) throw new h.HttpError(404, 'File uploads are off');
    if (!b && m === 'POST') return uploadFile(request, env, url, id, h);
    if (b && !c && (m === 'GET' || m === 'HEAD')) return getFile(request, env, id, b, h);
    if (b && !c && m === 'DELETE') return deleteFile(request, env, id, b, h);
  }
  throw new h.HttpError(404, 'Not found');
}
