// Notification bell: the latest things that happened in your polls, newest first (docs/features/notifications.md).
// Built from poll_events (the log behind push and the hourly email, kept EV_KEEP_DAYS days): the events you'd be told about by push
// or email (same prefs and rules as notifyEvent), not your own. Chat messages are one row per poll (who wrote, the newest message).
// Read state: users.bell = { t: everything up to t is read, r: row ids read one by one after that }.
// Worker helpers come in as `h` from worker.js (BELL_HELPERS), so this module has no imports.

const MAX_ITEMS = 50, MAX_POLLS = 40, MAX_READ = 200;
const ID = /^[ec]\d{1,15}$/;
// The one action a row offers (it opens the same place as the row, with a word on what to do there).
const ACT = { meeting_set: 'calendar', meeting_changed: 'calendar', meeting_proposed: 'vote', round_open: 'answer', question_open: 'answer',
  question_remind: 'answer', todo_remind: 'answer', ongoing_remind: 'answer', task_assigned: 'answer', question_added: 'answer', cost_remind: 'settle' };
const SAME = { answer: 'a', answer_changed: 'a', vote: 'v', qanswer: 'q' }; // the same person again: only their newest row

function readState(s, h) {
  const j = h.parseJ(s) || {};
  return { t: typeof j.t === 'string' ? j.t : '', r: Array.isArray(j.r) ? j.r.filter((x) => typeof x === 'string' && ID.test(x)).slice(-MAX_READ) : [] };
}

function chatText(names, n, mention, de) {
  const who = names[0] + (n > 1 ? (de ? ` und ${n - 1} ${n === 2 ? 'weitere Person' : 'weitere'}` : ` and ${n - 1} ${n === 2 ? 'other' : 'others'}`) : '');
  if (mention) return de ? `${who} hat dich im Chat erwähnt` : `${who} tagged you in the chat`;
  return de ? `${who} ${n > 1 ? 'haben' : 'hat'} im Chat geschrieben` : `${who} wrote in the chat`;
}

export async function bellFeed(request, env, user, h) {
  const lang = h.reqLang(request), de = lang === 'de';
  const since = new Date(Date.now() - h.EV_KEEP_DAYS * 86400000).toISOString();
  // (D1 allows only a few UNION terms per query, so ORs.)
  const { results: evs } = await env.DB.prepare(`SELECT id, poll_id, kind, actor_id, name, ref, tagged, at FROM poll_events
    WHERE at > ?2 AND (actor_id IS NULL OR actor_id != ?1)
      AND (poll_id IN (SELECT id FROM polls WHERE owner_id = ?1)
        OR poll_id IN (SELECT poll_id FROM participants WHERE user_id = ?1 OR (user_id IS NULL AND LOWER(email) = ?3))
        OR poll_id IN (SELECT poll_id FROM chat_reads WHERE user_id = ?1) OR poll_id IN (SELECT poll_id FROM answer_watch WHERE user_id = ?1))
      AND poll_id NOT IN (SELECT poll_id FROM poll_hidden WHERE user_id = ?1)
    ORDER BY id DESC LIMIT 400`).bind(user.id, since, String(user.email || '').toLowerCase()).all();
  const read = readState(await env.DB.prepare('SELECT bell FROM users WHERE id = ?').bind(user.id).first('bell'), h);
  const pids = [...new Set(evs.map((e) => e.poll_id))].slice(0, MAX_POLLS);
  if (!pids.length) return { items: [], unread: 0 };
  const ph = pids.map(() => '?').join(',');
  const [{ results: polls }, { results: reads }] = await env.DB.batch([
    env.DB.prepare(`SELECT * FROM polls WHERE id IN (${ph})`).bind(...pids),
    env.DB.prepare(`SELECT poll_id, read_at FROM chat_reads WHERE user_id = ? AND poll_id IN (${ph})`).bind(user.id, ...pids)]);
  const pollOf = new Map(polls.map((p) => [p.id, p])), readAt = new Map(reads.map((r) => [r.poll_id, r.read_at]));
  const nt = new Map(await Promise.all(polls.map(async (p) => [p.id, await h.ntFor(env, p, user.id)])));

  const rows = [], seen = new Set(), chats = new Map();
  for (const e of evs) {
    const poll = pollOf.get(e.poll_id), a = nt.get(e.poll_id), type = h.EV_TYPE[e.kind];
    if (!poll || !a || !type) continue;
    const ev = { ...e, tagged: e.tagged ? e.tagged.split(',') : [] };
    if (!h.wants(a, type, 'p', ev) && !h.wants(a, type, 'e', ev)) continue;
    if (e.kind === 'chat') {
      const c = chats.get(e.poll_id);
      if (!c) chats.set(e.poll_id, { e, names: [e.name], uids: new Set([e.actor_id]), mention: ev.tagged.includes(user.id) });
      else {
        if (!c.uids.has(e.actor_id)) { c.uids.add(e.actor_id); c.names.push(e.name); }
        if (ev.tagged.includes(user.id)) c.mention = true;
      }
      continue;
    }
    if (SAME[e.kind] && e.ref) { const k = e.poll_id + SAME[e.kind] + e.ref; if (seen.has(k)) continue; seen.add(k); }
    rows.push({ id: 'e' + e.id, e, poll, type, text: h.evText(ev, poll, lang) });
  }
  // Chat rows: the newest message from someone else (the log keeps no chat text).
  const cl = [...chats.values()];
  const msgs = cl.length ? await env.DB.batch(cl.map((c) => env.DB.prepare(
    'SELECT body FROM messages WHERE poll_id = ? AND user_id != ? AND created_at <= ? ORDER BY created_at DESC LIMIT 1').bind(c.e.poll_id, user.id, c.e.at))) : [];
  // Tags become @Name (account names), attached meetings a calendar sign.
  const tagIds = [...new Set(msgs.flatMap((x) => [...((x.results[0] || {}).body || '').matchAll(/<@([A-Za-z0-9_]{4,40})>/g)].map((t) => t[1])))].slice(0, 40);
  const { results: tn } = tagIds.length ? await env.DB.prepare(`SELECT id, name, email FROM users WHERE id IN (${tagIds.map(() => '?').join(',')})`)
    .bind(...tagIds).all() : { results: [] };
  const tagName = new Map(tn.map((u) => [u.id, u.name || u.email.split('@')[0]]));
  cl.forEach((c, i) => {
    const poll = pollOf.get(c.e.poll_id), body = ((msgs[i].results[0] || {}).body || '')
      .replace(/<@([A-Za-z0-9_]{4,40})>/g, (_, id) => '@' + (tagName.get(id) || '…')).replace(/<#m:[A-Za-z0-9_-]{1,24}>/g, '📅').replace(/\s+/g, ' ').trim();
    rows.push({ id: 'c' + c.e.id, e: c.e, poll, type: 'chat', mention: c.mention, quote: body.slice(0, 160),
      text: chatText(c.names, c.names.length, c.mention, de), chatRead: (readAt.get(poll.id) || '') >= c.e.at });
  });
  rows.sort((x, y) => (x.e.at < y.e.at ? 1 : x.e.at > y.e.at ? -1 : 0));
  const list = rows.slice(0, MAX_ITEMS);

  const uids = [...new Set(list.map((r) => r.e.actor_id).filter(Boolean))];
  const { results: us } = uids.length ? await env.DB.prepare(`SELECT id, avatar, LENGTH(avatar_img) AS img FROM users WHERE id IN (${uids.map(() => '?').join(',')})`)
    .bind(...uids).all() : { results: [] };
  const av = new Map(us.map((u) => [u.id, { avatar: u.avatar || '', avatarImg: u.img ? `/api/users/${u.id}/avatar?v=${u.img}` : '' }]));
  const rset = new Set(read.r);
  const items = list.map((r) => {
    const { e, poll, type } = r, tab = e.kind === 'cost_added' || e.kind === 'cost_remind' ? 'costs' : h.EV_TAB[type], act = r.type === 'chat' ? 'reply' : ACT[e.kind] || '';
    return { id: r.id, kind: r.mention ? 'mention' : r.type === 'chat' ? 'chat' : e.kind, type, at: e.at,
      poll: { id: poll.id, title: poll.title, icon: poll.icon || '' },
      who: e.actor_id ? { name: e.name, ...(av.get(e.actor_id) || { avatar: '', avatarImg: '' }) } : null,
      text: r.text, quote: r.quote || '', act,
      href: `/?p=${poll.id}` + (r.type === 'chat' ? '&chat=1' : tab ? `&tab=${tab}` : ''),
      unread: !(e.at <= read.t || rset.has(r.id) || r.chatRead) };
  });
  return { items, unread: items.filter((x) => x.unread).length };
}

// GET /api/me/bell → { items, unread }. POST /api/me/bell { read: [row ids] } | { all: true } → the same, after saving.
export async function bellRoute(request, env, m, h) {
  const user = h.requireUser(request);
  if (m === 'POST') {
    const b = await h.body(request);
    const cur = readState(await env.DB.prepare('SELECT bell FROM users WHERE id = ?').bind(user.id).first('bell'), h);
    let next;
    if (b.all === true) next = { t: h.now(), r: [] };
    else if (Array.isArray(b.read) && b.read.length && b.read.length <= 60 && b.read.every((x) => typeof x === 'string' && ID.test(x)))
      next = { t: cur.t, r: [...new Set([...cur.r, ...b.read])].slice(-MAX_READ) };
    else throw new h.HttpError(400, 'Invalid request');
    await env.DB.prepare('UPDATE users SET bell = ? WHERE id = ?').bind(JSON.stringify(next), user.id).run();
  } else if (m !== 'GET') throw new h.HttpError(405, 'Method not allowed');
  return h.json(await bellFeed(request, env, user, h));
}
