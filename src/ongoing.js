// Ongoing polls (kind 'ongoing', docs/features/ongoing-polls.md): one round whose dates roll forward with today,
// reminder rules, "Still all right?" (answers saved before polls.recheck_at count half until confirmed), the last saved
// versions of an answer, and turning a series or one-off poll into an ongoing one.
// Worker helpers come in as `h` from worker.js (ONGOING_HELPERS), so this module has no imports.

export const HORIZON_DEF = 56, HORIZON_MIN = 7, HORIZON_MAX = 365;
export const KEEP_PAST_DAYS = 90; // answers on older days are pruned by the cron (keeps the row small on the Free plan)
export const MAX_RULES = 5, MAX_SAVED = 5;
export const PAST_MODES = ['grey', 'hide'];
export const RECHECK_AUTO = ['month', 'meeting'];
const RULE_REFS = ['month', 'week', 'meeting'], RULE_TO = ['all', 'unanswered', 'unconfirmed'];
const REMIND_HOUR = 8; // UTC: rules send on their day from this hour on (not at night)

const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const wdOf = (d) => (new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7; // 0 = Monday
export const mondayOf = (d) => addDays(d, -wdOf(d));
const parse = (s, def) => { try { const v = s ? JSON.parse(s) : def; return v ?? def; } catch (e) { return def; } };

// ---- settings ----
// Rules: { id, n, unit: 'day'|'week', dir: 'before'|'after', ref: 'month'|'week'|'meeting', to: 'all'|'unanswered'|'unconfirmed', on }
export function parseRules(v, h) {
  if (v == null) return null;
  if (!Array.isArray(v) || v.length > MAX_RULES) throw new h.HttpError(400, `Add up to ${MAX_RULES} reminders`);
  const seen = new Set();
  const out = v.map((r) => {
    if (!r || typeof r !== 'object') throw new h.HttpError(400, 'Invalid reminder');
    let id = typeof r.id === 'string' && /^[a-z0-9]{1,12}$/i.test(r.id) ? r.id : h.randomId(6);
    if (seen.has(id)) id = h.randomId(6);
    seen.add(id);
    const unit = r.unit === 'week' ? 'week' : 'day', dir = r.dir === 'after' ? 'after' : 'before';
    if (!RULE_REFS.includes(r.ref)) throw new h.HttpError(400, 'Invalid reminder');
    const to = RULE_TO.includes(r.to) ? r.to : 'all';
    return { id, n: h.int(r.n ?? 1, 0, unit === 'week' ? 8 : 60, 'Reminder days'), unit, dir, ref: r.ref, to, on: r.on !== false };
  });
  return out.length ? JSON.stringify(out) : null;
}
export const rulesOf = (poll) => (Array.isArray(parse(poll.remind_rules, [])) ? parse(poll.remind_rules, []) : []);

// ---- dates ----
// The round's stored range: the last KEEP_PAST_DAYS days (answers there are kept) up to today + horizon.
export function rollRange(poll, inst, t) {
  const floor = addDays(t, -KEEP_PAST_DAYS);
  return { start_date: inst.start_date > floor ? inst.start_date : floor, end_date: addDays(t, poll.horizon_days || HORIZON_DEF) };
}
// The dates the page shows: from this week's Monday (past days greyed) or from today ('hide').
export const shownFrom = (poll, t) => (poll.past_mode === 'hide' ? t : mondayOf(t));

// Entries on days before `from` go (they can no longer be shown or matter for planning).
export function pruneEntries(entries, from) {
  const e = parse(entries, {}), out = {};
  let cut = false;
  for (const k of Object.keys(e)) { if (k >= from) out[k] = e[k]; else cut = true; }
  return cut ? JSON.stringify(out) : null;
}
// The answer's last saved versions, newest first: the one being replaced goes to the front.
export function pushSaved(saved, entries, at) {
  const list = parse(saved, []).filter((x) => x && typeof x === 'object');
  if (!entries || entries === '{}') return list.length ? JSON.stringify(list) : null;
  if (list[0] && JSON.stringify(list[0].entries) === entries) return JSON.stringify(list);
  return JSON.stringify([{ at, entries: parse(entries, {}) }, ...list].slice(0, MAX_SAVED));
}
export const savedOf = (r) => parse(r.saved, []).filter((x) => x && x.at && x.entries && typeof x.entries === 'object');

// ---- reminder rules ----
const meetingDates = (inst) => new Set(parse(inst.meetings, []).filter((m) => m && m.date && !m.proposed).map((m) => m.date));
// The anchor date a rule fires for today (the month start, Monday or meeting it counts from), or null.
export function ruleAnchor(rule, t, inst) {
  const off = rule.n * (rule.unit === 'week' ? 7 : 1), a = rule.dir === 'before' ? addDays(t, off) : addDays(t, -off);
  if (rule.ref === 'month') return a.endsWith('-01') ? a : null;
  if (rule.ref === 'week') return wdOf(a) === 0 ? a : null;
  return meetingDates(inst).has(a) ? a : null;
}
// The next day a rule will send on (for the Settings row), within a year; null if none is known.
export function ruleNext(rule, t, inst) {
  for (let i = 0; i < 400; i++) { const d = addDays(t, i); if (ruleAnchor(rule, d, inst)) return d; }
  return null;
}
// Who a rule reaches: participant rows (participantRows) with an address, filtered by `to`.
export function ruleTargets(rule, rows, poll) {
  const r = rows.filter((p) => p.mail_to);
  if (rule.to === 'unanswered') return r.filter((p) => !p.here);
  if (rule.to === 'unconfirmed') return r.filter((p) => p.here && poll.recheck_at && (p.last || '') < poll.recheck_at);
  return r;
}
// Did "ask everyone" come due today by itself? (1st of the month, or the day after a meeting)
export function recheckDue(poll, t, inst) {
  if ((poll.recheck_at || '') >= t) return false;
  if (poll.recheck_auto === 'month') return t.endsWith('-01');
  if (poll.recheck_auto === 'meeting') return meetingDates(inst).has(addDays(t, -1));
  return false;
}

// ---- Worker side ----
// The ongoing round: the newest one. Its range rolls with today; answers on days that fell out are pruned.
export async function rollOngoing(env, h, poll) {
  const inst = await env.DB.prepare('SELECT * FROM instances WHERE poll_id = ? ORDER BY seq DESC LIMIT 1').bind(poll.id).first();
  if (!inst) return null;
  const t = h.today(), r = rollRange(poll, inst, t);
  if (r.start_date === inst.start_date && r.end_date === inst.end_date) return inst;
  await env.DB.prepare('UPDATE instances SET start_date = ?, end_date = ? WHERE id = ?').bind(r.start_date, r.end_date, inst.id).run();
  if (r.start_date !== inst.start_date) {
    const { results } = await env.DB.prepare('SELECT id, entries FROM responses WHERE instance_id = ?').bind(inst.id).all();
    const stmts = [];
    for (const x of results) { const e = pruneEntries(x.entries, r.start_date); if (e) stmts.push(env.DB.prepare('UPDATE responses SET entries = ? WHERE id = ?').bind(e, x.id)); }
    if (stmts.length) await env.DB.batch(stmts);
  }
  return { ...inst, ...r };
}

// Hourly: roll the range, ask "Still all right?" when it's due by itself, and send reminder rules that fall on today.
export async function ongoingCron(env, h, poll) {
  const inst = await rollOngoing(env, h, poll);
  if (!inst) return;
  const t = h.today();
  if (recheckDue(poll, t, inst)) {
    poll.recheck_at = h.now();
    await env.DB.prepare('UPDATE polls SET recheck_at = ? WHERE id = ?').bind(poll.recheck_at, poll.id).run();
  }
  if (new Date().getUTCHours() < REMIND_HOUR) return;
  const rules = rulesOf(poll).filter((r) => r.on);
  if (!rules.length) return;
  const state = parse(poll.remind_state, {});
  let rows = null;
  for (const rule of rules) {
    const a = ruleAnchor(rule, t, inst);
    if (!a || state[rule.id] === a) continue;
    state[rule.id] = a;
    const claim = await env.DB.prepare('UPDATE polls SET remind_state = ? WHERE id = ? AND remind_state IS ?').bind(JSON.stringify(state), poll.id, poll.remind_state ?? null).run();
    if (!claim.meta || !claim.meta.changes) return; // another run got there first
    poll.remind_state = JSON.stringify(state);
    rows = rows || (await h.participantRows(env, poll.id, inst.id));
    await h.ruleMail(env, poll, inst, rule, ruleTargets(rule, rows, poll));
  }
}

// POST /api/polls/:id/recheck — "Ask everyone": answers saved before now count half until confirmed.
export async function recheckNow(request, env, h, id) {
  const poll = await h.loadPoll(env, id);
  await h.requireAdmin(request, env, poll, 'manage');
  if (poll.kind !== 'ongoing') throw new h.HttpError(400, 'Only ongoing polls ask this');
  const at = h.now();
  await env.DB.prepare('UPDATE polls SET recheck_at = ?, updated_at = ? WHERE id = ?').bind(at, at, id).run();
  return h.json({ ok: true, recheckAt: at });
}

// POST /api/polls/:id/responses/:rid/confirm — "Still all right?" → Confirm: the answer counts fully again, unchanged.
export async function confirmResponse(request, env, h, id, rid) {
  const poll = await h.loadPoll(env, id);
  const r = await h.loadResponse(env, id, rid);
  const admin = await h.isAdmin(request, env, poll, 'manage');
  if (!admin && !(await h.canEditResponse(request, env, r))) throw new h.HttpError(403, 'Not your response');
  if (!admin) await h.checkPassword(env, request, poll);
  const at = h.now();
  await env.DB.prepare('UPDATE responses SET updated_at = ? WHERE id = ?').bind(at, rid).run();
  return h.json({ ok: true, updatedAt: at });
}

// Merge answers by date: later lists win on the same date.
export function mergeEntries(list, from) {
  const out = {};
  for (const e of list) for (const [k, v] of Object.entries(parse(e, {}))) if (k >= from) out[k] = v;
  return out;
}
// What converting would keep: the reminder rule made from a series' "opens N days before".
export function convertRules(poll) {
  if (poll.kind !== 'series' || !poll.open_days) return null;
  const week = poll.open_days % 7 === 0 && poll.open_days <= 56;
  return JSON.stringify([{ id: 'open', n: week ? poll.open_days / 7 : Math.min(poll.open_days, 60), unit: week ? 'week' : 'day', dir: 'before',
    ref: poll.unit === 'week' ? 'week' : 'month', to: 'all', on: true }]);
}

// POST /api/polls/:id/convert { to: 'ongoing' } — a series or one-off poll becomes ongoing. The newest round stays and rolls;
// every person's answers from all rounds are merged into it by date (newer rounds win); older rounds stay, closed, read only.
export async function convertPoll(request, env, h, id) {
  const poll = await h.loadPoll(env, id);
  await h.requireAdmin(request, env, poll, 'manage');
  const b = await h.body(request);
  if (b.to !== 'ongoing') throw new h.HttpError(400, 'Invalid kind');
  if (poll.kind === 'ongoing') return h.json({ ok: true });
  if (poll.kind === 'weekly') throw new h.HttpError(400, 'A weekly schedule can’t become ongoing');
  const { results: all } = await env.DB.prepare('SELECT * FROM instances WHERE poll_id = ? ORDER BY seq').bind(id).all();
  const target = all[all.length - 1];
  if (!target) throw new h.HttpError(404, 'This poll has no open rounds');
  const t = h.today(), from = addDays(t, -KEEP_PAST_DAYS), at = h.now(), stmts = [];
  const np = { ...poll, kind: 'ongoing', horizon_days: poll.horizon_days || HORIZON_DEF };
  const range = rollRange(np, { start_date: all.reduce((m, i) => (i.start_date < m ? i.start_date : m), target.start_date) }, t);
  if (all.length > 1) {
    const { results: rs } = await env.DB.prepare('SELECT r.*, i.seq FROM responses r JOIN instances i ON i.id = r.instance_id WHERE r.poll_id = ? ORDER BY i.seq, r.updated_at').bind(id).all();
    const by = new Map();
    for (const r of rs) { if (!r.participant_id) continue; if (!by.has(r.participant_id)) by.set(r.participant_id, []); by.get(r.participant_id).push(r); }
    for (const list of by.values()) {
      const merged = JSON.stringify(mergeEntries(list.map((r) => r.entries), from)), mine = list.find((r) => r.instance_id === target.id), last = list[list.length - 1];
      if (mine) { if (merged !== mine.entries) stmts.push(env.DB.prepare('UPDATE responses SET entries = ? WHERE id = ?').bind(merged, mine.id)); }
      else if (merged !== '{}') stmts.push(env.DB.prepare('INSERT INTO responses (id, poll_id, instance_id, name, email, comment, entries, edit_hash, participant_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
        .bind(h.randomId(12), id, target.id, last.name, last.email, last.comment || '', merged, last.edit_hash, last.participant_id, at, last.updated_at));
    }
    stmts.push(env.DB.prepare("UPDATE instances SET status = 'closed' WHERE poll_id = ? AND id != ?").bind(id, target.id));
  }
  stmts.push(env.DB.prepare("UPDATE instances SET start_date = ?, end_date = ?, deadline = NULL, status = 'open' WHERE id = ?").bind(range.start_date, range.end_date, target.id));
  const rules = poll.remind_rules || convertRules(poll);
  stmts.push(env.DB.prepare("UPDATE polls SET kind = 'ongoing', horizon_days = ?, remind_rules = ?, updated_at = ? WHERE id = ?").bind(np.horizon_days, rules, at, id));
  await env.DB.batch(stmts);
  return h.json({ ok: true });
}
