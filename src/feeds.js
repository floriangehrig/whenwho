// Live calendar links (.ics feeds calendar apps subscribe to): one per poll group (poll_folders) and one for all my polls
// (users.feed_token). Each has a full link and a busy-only twin, and saved options (feed_opts) for what it includes.
// See docs/features/poll-groups.md. Worker helpers come in as `h` from worker.js (FEED_HELPERS), so this module has no imports.

const FEED_RE = /^[A-Za-z0-9_-]{20,64}$/;
const BUSY_FEED_RE = /^b\.([A-Za-z0-9]{6,20})\.([0-9a-f]{32})$/; // poll group: b.<group id>.<sig>
const ALL_RE = /^a\.([A-Za-z0-9_-]{20,64})$/; // all my polls: a.<token>
const ALL_BUSY_RE = /^ab\.([0-9a-f]{32})$/; // its busy twin: ab.<sig>
const FEED_KEEP_DAYS = 366; // meetings that ended longer ago stay out of the feed
export const MAX_FEED_POLLS = 100;

// ---- options: { m, d, v } = meetings, reply-by dates, votes (proposed times). '' (old rows) = meetings only. ----
export function feedOpts(raw) {
  let o = {};
  try { o = raw ? JSON.parse(raw) : {}; } catch {}
  if (!o || typeof o !== 'object') o = {};
  return { m: o.m === undefined ? 1 : o.m ? 1 : 0, d: o.d ? 1 : 0, v: o.v ? 1 : 0 };
}
// Validates { m, d, v } from a request; returns the JSON to store.
export function feedOptsInput(b, h) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) throw new h.HttpError(400, 'Invalid calendar options');
  const out = {};
  for (const k of ['m', 'd', 'v']) {
    if (b[k] === undefined) { out[k] = k === 'm' ? 1 : 0; continue; }
    if (typeof b[k] !== 'boolean' && b[k] !== 0 && b[k] !== 1) throw new h.HttpError(400, 'Invalid calendar options');
    out[k] = b[k] ? 1 : 0;
  }
  if (!out.m && !out.d && !out.v) throw new h.HttpError(400, 'Pick at least one thing for the calendar');
  return JSON.stringify(out);
}

const busySig = async (token, h) => (await h.sha256(`busy:${token}`)).slice(0, 32);
export const groupFeedPaths = async (f, h) => ({ feed: `/api/feeds/${f.feed_token}.ics`, busyFeed: `/api/feeds/b.${f.id}.${await busySig(f.feed_token, h)}.ics`, opts: feedOpts(f.feed_opts) });
const allPaths = (u) => ({ feed: `/api/feeds/a.${u.feed_token}.ics`, busyFeed: `/api/feeds/ab.${u.feed_busy_token}.ics`, opts: feedOpts(u.feed_opts) });

// A reply-by date as an all-day, free (transparent) event.
function deadlineIcs(poll, iid, day, link, h) {
  const de = poll.lang === 'de', d = day.replace(/-/g, '');
  const stamp = h.now().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return ['BEGIN:VEVENT', `UID:dl-${iid}@whenwho`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${h.addDays(day, 1).replace(/-/g, '')}`,
    `SUMMARY:${h.icsEscape(`⏰ ${de ? 'Antworten bis' : 'Reply by'} · ${poll.title}`)}`, 'TRANSP:TRANSPARENT',
    `DESCRIPTION:${h.icsEscape(`${de ? 'Antworte bis heute' : 'Answer by today'}: ${link}`)}`, 'END:VEVENT'];
}

// The .ics of a set of polls for user uid: confirmed meetings they're in (inMeeting, as on Upcoming; repeats as RRULE,
// SUMMARY "Meeting · Poll", meetings ended over a year ago left out), plus by opts: reply-by dates of open rounds (owner, or
// not answered yet) and proposed times up for a vote in open rounds (TENTATIVE). busy = meeting time blocks only.
async function feedIcs(request, env, url, { uid, ids, name, file, busy, opts }, h) {
  ids = ids.slice(0, MAX_FEED_POLLS);
  const { results: rows } = ids.length ? await env.DB.prepare(
    `SELECT p.id AS pid, p.title, p.description, p.lang, p.answer_mode, p.hour_start, p.hour_end, p.kind, p.unit, p.owner_id,
       i.id AS iid, i.seq, i.start_date, i.end_date, i.status, i.deadline, i.meetings, i.questions,
       (SELECT r.id FROM responses r JOIN participants pa ON pa.id = r.participant_id WHERE pa.user_id = ?1 AND r.instance_id = i.id LIMIT 1) AS rid
     FROM polls p JOIN instances i ON i.poll_id = p.id
     WHERE p.id IN (SELECT value FROM json_each(?2)) AND (p.owner_id = ?1 OR p.id IN (SELECT poll_id FROM participants WHERE user_id = ?1))
     ORDER BY p.id, i.seq LIMIT 2000`).bind(uid, JSON.stringify(ids)).all() : { results: [] };
  const cutoff = h.addDays(h.now().slice(0, 10), -FEED_KEEP_DAYS);
  const lastDay = (mt) => (mt.repeat ? mt.repeat.until || '9999-12-31' : mt.endDate || mt.date);
  const meetings = busy || opts.m, deadlines = !busy && opts.d, votes = !busy && opts.v;
  const base = h.siteUrl(env, url.origin), byPoll = new Map();
  for (const row of rows) {
    const mine = row.rid ? { id: row.rid } : null, own = row.owner_id === uid, open = h.effStatus(row) === 'open';
    const all = h.jsonList(row.meetings).filter((mt) => h.isDate(mt.date) && lastDay(mt) >= cutoff && h.inMeeting(mt, mine, own));
    const ms = meetings ? all.filter((mt) => !mt.proposed) : [];
    const vs = votes && open ? all.filter((mt) => mt.proposed) : [];
    const dl = deadlines && open && h.isDate(row.deadline) && (own || !mine) ? row.deadline : null;
    if (!ms.length && !vs.length && !dl) continue;
    if (!byPoll.has(row.pid)) byPoll.set(row.pid, { poll: { id: row.pid, title: row.title, description: row.description, lang: row.lang, answer_mode: row.answer_mode,
      hour_start: row.hour_start, hour_end: row.hour_end, kind: row.kind, unit: row.unit, owner_id: row.owner_id }, meetings: [], votes: [], dls: [], insts: [] });
    const e = byPoll.get(row.pid);
    e.meetings.push(...ms); e.votes.push(...vs);
    if (dl) e.dls.push([row.iid, dl]);
    if (!busy && ms.some((mt) => mt.inc)) e.insts.push({ ...row, id: row.iid, meetings: JSON.stringify(ms) });
  }
  let budget = 15; // answer texts read a round's answers (2 queries each); keep within the Free plan's per-request limit
  const parts = [];
  for (const pid of ids) {
    const e = byPoll.get(pid);
    if (!e) continue;
    const insts = e.insts.slice(0, Math.max(0, budget)); budget -= insts.length;
    const link = `${base}/?p=${pid}`;
    parts.push({ poll: e.poll, meetings: e.meetings, link, texts: insts.length ? await h.meetingAnswerTexts(env, e.poll, insts) : null, suffix: e.poll.title,
      extra: [...e.votes.flatMap((mt) => h.meetingToIcs(mt, e.poll, link, null, { suffix: e.poll.title, vote: true })),
        ...e.dls.flatMap(([iid, day]) => deadlineIcs(e.poll, iid, day, link, h))] });
  }
  return new Response(request.method === 'HEAD' ? null : h.buildIcsMulti(busy ? 'Busy · when-who' : name, parts, { busy }), {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'content-disposition': `inline; filename="${busy ? 'busy' : file}.ics"`,
      'cache-control': 'private, max-age=900', 'x-robots-tag': 'noindex' },
  });
}

// GET /api/feeds/<token>.ics — any calendar link (calendar apps fetch it without cookies; the token is the secret).
// <token> = poll group full link, b.<group>.<sig> = its busy link, a.<token> = all my polls, ab.<sig> = their busy link.
export async function feedRoute(request, env, url, raw, h) {
  const token = raw.replace(/\.ics$/, '');
  await h.checkThrottle(env, request, 'feed', { max: 20, msg: `Too many calendar link attempts. Try again in ${h.FAIL_WINDOW_MIN} minutes.` });
  const fail = async () => { await h.recordFail(env, request, 'feed'); throw new h.HttpError(404, 'Calendar not found'); };
  let m;
  if ((m = ALL_RE.exec(token)) || (m = ALL_BUSY_RE.exec(token))) {
    const busy = token.startsWith('ab.');
    const u = await env.DB.prepare(`SELECT id, feed_opts FROM users WHERE ${busy ? 'feed_busy_token' : 'feed_token'} = ?`).bind(m[1]).first();
    if (!u) return fail();
    const { results } = await env.DB.prepare(
      `SELECT id FROM polls WHERE (owner_id = ?1 OR id IN (SELECT poll_id FROM participants WHERE user_id = ?1))
         AND id NOT IN (SELECT poll_id FROM poll_hidden WHERE user_id = ?1) ORDER BY updated_at DESC LIMIT ${MAX_FEED_POLLS}`).bind(u.id).all();
    return feedIcs(request, env, url, { uid: u.id, ids: results.map((r) => r.id), name: 'when-who', file: 'when-who', busy, opts: feedOpts(u.feed_opts) }, h);
  }
  let f = null;
  const bm = BUSY_FEED_RE.exec(token);
  if (bm) {
    const row = await env.DB.prepare('SELECT id, user_id, name, icon, polls, feed_token, feed_opts FROM poll_folders WHERE id = ?').bind(bm[1]).first();
    if (row && h.safeEqual(await busySig(row.feed_token, h), bm[2])) f = row;
  } else if (FEED_RE.test(token)) f = await env.DB.prepare('SELECT id, user_id, name, icon, polls, feed_opts FROM poll_folders WHERE feed_token = ?').bind(token).first();
  if (!f) return fail();
  return feedIcs(request, env, url, { uid: f.user_id, ids: h.jsonList(f.polls), name: `${f.icon ? f.icon + ' ' : ''}${f.name} · when-who`,
    file: f.name.replace(/[^\w\- ]+/g, '').trim() || 'meetings', busy: !!bm, opts: feedOpts(f.feed_opts) }, h);
}

// /api/me/feed — the all-polls calendar link: GET (made on first use) → { feed, busyFeed, opts }, PATCH { opts }, POST /reset.
export async function myFeedRoute(request, env, sub, m, h) {
  const user = h.requireUser(request);
  const load = () => env.DB.prepare('SELECT feed_token, feed_busy_token, feed_opts FROM users WHERE id = ?').bind(user.id).first();
  const newToken = async () => {
    const token = h.secret();
    await env.DB.prepare('UPDATE users SET feed_token = ?, feed_busy_token = ? WHERE id = ?').bind(token, await busySig(token, h), user.id).run();
  };
  if (!sub && m === 'GET') {
    let u = await load();
    if (!u.feed_token) { await newToken(); u = await load(); }
    return h.json(allPaths(u));
  }
  if (!sub && m === 'PATCH') {
    const b = await h.body(request);
    await env.DB.prepare('UPDATE users SET feed_opts = ? WHERE id = ?').bind(feedOptsInput(b.opts, h), user.id).run();
    let u = await load();
    if (!u.feed_token) { await newToken(); u = await load(); }
    return h.json(allPaths(u));
  }
  if (sub === 'reset' && m === 'POST') { await newToken(); return h.json(allPaths(await load())); }
  throw new h.HttpError(404, 'Not found');
}
