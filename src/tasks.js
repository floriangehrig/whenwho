// To-dos: sign-up lists (questions of type 'signup'). People take items, add their own, organisers assign them.
// See docs/features/todos.md. Worker helpers come in as `h` from worker.js (TASK_HELPERS), so this module has no imports.
// Answers live in the claimant's own form_answers.extra: a[qid] = taken item ids, by[qid] = assigned ones, done[qid] = ticked ones,
// add[qid] = their own items ({ id, label, slots? }).

export const SLOTS_MAX = 99;
const ACTS = ['claim', 'drop', 'add', 'remove', 'done', 'undone', 'assign', 'unassign'];
const MARKS = ['a', 'by', 'done'];

const list = (x, k, qid) => (x[k] && Array.isArray(x[k][qid]) ? x[k][qid] : []);
function setMark(x, k, qid, oid, on) {
  const cur = list(x, k, qid).filter((o) => o !== oid);
  if (on) cur.push(oid);
  if (!x[k] || typeof x[k] !== 'object') x[k] = {};
  if (cur.length) x[k][qid] = cur; else delete x[k][qid];
  if (!Object.keys(x[k]).length) delete x[k];
}
const dropItem = (x, qid, oid) => { for (const k of MARKS) setMark(x, k, qid, oid, false); };

// The list's items: the organiser's options, then everyone's own ones (with the adder's participant id).
export function taskItems(q, rows) {
  const out = (q.options || []).map((o) => ({ ...o }));
  for (const r of rows) for (const o of list(r.x, 'add', q.id)) if (o && typeof o.id === 'string') out.push({ ...o, own: r.participant_id });
  return out;
}
// How many people took each item: { qid: { oid: n } } for the round's signup questions.
export function taskCounts(qs, rows) {
  const out = {};
  for (const q of qs) {
    if (q.type !== 'signup') continue;
    const ids = new Set(taskItems(q, rows).map((o) => o.id)), m = {};
    for (const r of rows) for (const oid of list(r.x, 'a', q.id)) if (ids.has(oid)) m[oid] = (m[oid] || 0) + 1;
    out[q.id] = m;
  }
  return out;
}
// by / done of one row for the signup questions the caller may see (next to extraFor's answers in GET /api/polls/:id).
export function taskMarks(x, qs, full) {
  const out = {};
  for (const k of ['by', 'done']) {
    const m = {};
    for (const q of qs) if (q.type === 'signup' && (full || q.vis !== 'owner') && list(x, k, q.id).length) m[q.id] = list(x, k, q.id);
    if (Object.keys(m).length) out[k] = m;
  }
  return out;
}
// PUT …/form never changes to-do answers: copy them from the old row.
export function keepTasks(q, old, out) {
  for (const k of [...MARKS, 'add']) {
    const v = old[k] && old[k][q.id];
    if (v !== undefined) { if (!out[k]) out[k] = {}; out[k][q.id] = v; }
  }
}
const parseRows = (h, results) => results.map((r) => ({ ...r, x: h.parseExtra(r.extra) }));

// POST /api/polls/:id/instances/:iid/tasks { qid, act, oid?, pid?, label?, slots?, name?, email?, fid?, rid? }
export async function tasksRoute(request, env, ctx, url, id, iid, h) {
  const poll = await h.loadPoll(env, id);
  const admin = await h.isAdmin(request, env, poll, 'manage');
  if (!(await h.isAdmin(request, env, poll))) await h.checkPassword(env, request, poll);
  const inst = await h.loadInstance(env, id, iid);
  const b = await h.body(request);
  const act = b.act;
  if (!ACTS.includes(act)) throw new h.HttpError(400, 'Invalid action');
  const q = h.questionsOf(inst).find((x) => x.id === b.qid && x.type === 'signup');
  if (!q) throw new h.HttpError(404, 'To-do list not found');
  const user = h.userOf(request);
  await h.requireInvited(env, poll, user, admin, request);
  const open = h.effStatus(inst) === 'open';
  const { results } = await env.DB.prepare('SELECT id, participant_id, extra, edit_hash FROM form_answers WHERE instance_id = ?').bind(iid).all();
  const rows = parseRows(h, results), items = taskItems(q, rows);
  const item = typeof b.oid === 'string' ? items.find((o) => o.id === b.oid) : null;
  if (act !== 'add' && !item) throw new h.HttpError(404, 'To-do not found');
  // Everyone items (packing lists): nobody takes them; done / undone tick them for my own bag.
  if (item && item.each && !['done', 'undone', 'remove'].includes(act)) throw new h.HttpError(400, 'Everyone brings this one: tick it when it’s packed');
  const packing = !!(item && item.each && act === 'done');
  const taking = act === 'claim' || act === 'add' || act === 'assign' || packing;
  if (!admin) {
    if (taking || act === 'drop' || act === 'remove') {
      if (!open) throw new h.HttpError(409, 'This poll is closed');
      if (q.closed) throw new h.HttpError(409, 'Answers are closed');
    }
  }

  // Whose row changes: the assignee's for assign / unassign (organisers only), else the caller's.
  let part, row, editKey = null;
  if (act === 'assign' || act === 'unassign') {
    if (!admin) throw new h.HttpError(403, 'Only organisers can assign to-dos');
    part = typeof b.pid === 'string' && h.ID_RE.test(b.pid) ? await env.DB.prepare('SELECT * FROM participants WHERE id = ? AND poll_id = ?').bind(b.pid, id).first() : null;
    if (!part) throw new h.HttpError(404, 'Person not found');
    row = rows.find((r) => r.participant_id === part.id) || null;
  } else {
    ({ part, row } = await h.formIdentity(request, env, id, iid, { fid: b.fid, rid: b.rid }));
    if (row) row = rows.find((r) => r.id === row.id) || null;
    if (!part && !(act === 'remove' && admin)) {
      if (!taking) throw new h.HttpError(403, 'Not your to-do');
      part = await h.formPerson(request, env, poll, id, iid, user, b, admin);
    }
    if (taking && !admin) {
      const meetings = h.jsonList(inst.meetings);
      const { results: responses } = q.who.mode === 'free'
        ? await env.DB.prepare('SELECT participant_id, entries FROM responses WHERE instance_id = ?').bind(iid).all() : { results: [] };
      if (!h.canAnswer(q, part, meetings, responses)) throw new h.HttpError(403, 'This question is for other people');
    }
  }
  const x = row ? row.x : {}, others = rows.filter((r) => !row || r.id !== row.id);
  const mine = (oid) => list(x, 'a', q.id).includes(oid);
  const full = (o) => o.slots && !mine(o.id) && others.filter((r) => list(r.x, 'a', q.id).includes(o.id)).length >= o.slots;
  const writes = []; // other rows to update (remove clears everyone's claims)
  let label = item ? item.label : '';

  if (act === 'claim' || act === 'assign') {
    if (full(item)) throw new h.HttpError(409, 'That to-do is already taken', { code: 'task_full' });
    if (act === 'assign' && !mine(item.id)) setMark(x, 'by', q.id, item.id, true);
    setMark(x, 'a', q.id, item.id, true);
  } else if (act === 'drop' || act === 'unassign') {
    if (act === 'drop' && !admin && list(x, 'by', q.id).includes(item.id)) throw new h.HttpError(403, 'An organiser gave you this to-do');
    dropItem(x, q.id, item.id);
  } else if (item && item.each && (act === 'done' || act === 'undone')) {
    setMark(x, 'a', q.id, item.id, act === 'done'); // packed = in a and done together
    setMark(x, 'done', q.id, item.id, act === 'done');
  } else if (act === 'done' || act === 'undone') {
    if (!mine(item.id)) throw new h.HttpError(403, 'Not your to-do');
    setMark(x, 'done', q.id, item.id, act === 'done');
  } else if (act === 'add') {
    if (!q.add && !admin) throw new h.HttpError(403, 'Only the organiser can add to-dos here');
    label = h.str(b.label, 120, 'To-do', true);
    if (items.some((o) => o.label.toLowerCase() === label.toLowerCase())) throw new h.HttpError(409, 'That to-do is already on the list');
    const own = list(x, 'add', q.id);
    if (own.length >= h.MAX_ADD_OPTIONS) throw new h.HttpError(400, `Up to ${h.MAX_ADD_OPTIONS} of your own to-dos per list`);
    const slots = b.slots == null || b.slots === '' ? undefined : h.int(b.slots, 1, SLOTS_MAX, 'People needed');
    const o = { id: h.randomId(8), label, ...(slots ? { slots } : {}) };
    x.add = { ...(x.add || {}), [q.id]: [...own, o] };
    setMark(x, 'a', q.id, o.id, true);
  } else if (act === 'remove') {
    if (item.own == null) throw new h.HttpError(403, 'Only the organiser can remove this to-do');
    if (!admin && (!part || item.own !== part.id)) throw new h.HttpError(403, 'Not your to-do');
    for (const r of rows) {
      const target = row && r.id === row.id ? x : r.x, had = JSON.stringify(target);
      dropItem(target, q.id, item.id);
      const own = list(target, 'add', q.id).filter((o) => o.id !== item.id);
      if (target.add) { if (own.length) target.add[q.id] = own; else { delete target.add[q.id]; if (!Object.keys(target.add).length) delete target.add; } }
      if (target !== x && JSON.stringify(target) !== had) writes.push(r);
    }
  }

  const t = h.now(), raw = (v) => (Object.keys(v).length ? JSON.stringify(v) : null);
  const stmts = writes.map((r) => env.DB.prepare('UPDATE form_answers SET extra = ?, updated_at = ? WHERE id = ?').bind(raw(r.x), t, r.id));
  let fid = row && row.id;
  if (row) stmts.push(env.DB.prepare('UPDATE form_answers SET extra = ?, updated_at = ? WHERE id = ?').bind(raw(x), t, row.id));
  else if (part && act !== 'remove') {
    fid = h.randomId(12);
    if (!user && act !== 'assign') editKey = h.secret();
    stmts.push(env.DB.prepare('INSERT INTO form_answers (id, poll_id, instance_id, participant_id, extra, edit_hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(fid, id, iid, part.id, raw(x), editKey ? await h.sha256('edit:' + editKey) : null, t, t));
  }
  if (stmts.length) await env.DB.batch(stmts);

  if (act === 'claim' || act === 'add') h.fireEvent(ctx, env, poll, { kind: 'qanswer', iid, actor: user && user.id, name: part.name, ref: part.id });
  if (act === 'assign' && !(user && part.user_id === user.id))
    ctx.waitUntil(notifyAssigned(env, h, poll, inst, part, label, user, h.siteUrl(env, url.origin)).catch((e) => console.error('task_assigned', e)));

  const after = rows.map((r) => (row && r.id === row.id ? { ...r, x } : r));
  if (!row && part && act !== 'remove') after.push({ id: fid, participant_id: part.id, x });
  const meRow = act === 'assign' || act === 'unassign' || !part ? null : x;
  return h.json({ ok: true, taken: taskCounts([q], after)[q.id], ...(meRow ? { id: fid, pid: part.id, name: part.name, extra: meRow } : {}), ...(editKey ? { editKey } : {}) });
}

// Tells the assignee: their account gets a task_assigned event (push / digest), a guest with an address an email.
async function notifyAssigned(env, h, poll, inst, part, label, actor, base) {
  const p = (await h.participantRows(env, poll.id, inst.id)).find((r) => r.id === part.id);
  if (!p) return;
  let uid = p.user_id;
  if (!uid && h.EMAIL_RE.test(p.mail_to)) uid = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(p.mail_to.toLowerCase()).first('id');
  const name = (actor && actor.name) || '';
  if (uid) {
    await h.notifyEvent(env, poll, { kind: 'task_assigned', iid: inst.id, actor: actor ? actor.id : null, name, tagged: [uid], ref: JSON.stringify({ t: label.slice(0, 120) }) });
    return;
  }
  if (!h.EMAIL_RE.test(p.mail_to) || !h.emailEnabled(env) || !base) return;
  const link = `${base}/?p=${poll.id}`, tab = '&tab=questions';
  const pl = (await h.personalLinks(env, poll, [p])).get(p.mail_to.toLowerCase());
  const { subject, text, html } = taskMail(h, poll, name, { label, link: pl ? pl.replace('#', tab + '#') : link + tab });
  await h.sendMail(env, poll, { to: [p.mail_to], subject, text, html, quota: true, pitch: 'compact' });
}
function taskMail(h, poll, name, { label, link }) {
  const de = poll.lang === 'de', title = poll.title, who = name || (de ? 'Die Organisation' : 'The organiser');
  const L = de ? {
    subject: `Neue Aufgabe für dich: ${label}`,
    intro: `${who} hat dir bei „${title}“ eine Aufgabe gegeben.`, k: 'Aufgabe', button: 'Aufgaben ansehen', orLink: 'Oder öffne diesen Link:',
    foot: `Du bekommst diese E-Mail, weil du bei dieser when-who-Umfrage dabei bist. Antworte auf diese E-Mail, um ${name || 'die Organisation'} zu erreichen.`,
  } : {
    subject: `New to-do for you: ${label}`,
    intro: `${who} gave you a to-do for “${title}”.`, k: 'To-do', button: 'See your to-dos', orLink: 'Or open this link:',
    foot: `You're getting this because you're in this when-who poll. Reply to this email to reach ${name || 'the organiser'}.`,
  };
  const facts = [[L.k, label]];
  const text = [L.intro, '', `${L.k}: ${label}`, '', link].join('\n') + `\n\n—\n${L.foot}`;
  const html = h.mailBlocks({ title, icon: poll.icon, intro: L.intro, facts, button: { href: link, label: L.button }, orLink: L.orLink, pitchSlot: true, foot: L.foot });
  return { subject: L.subject, text, html };
}
