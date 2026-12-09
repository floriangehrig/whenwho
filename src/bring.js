// Lists that come with meetings (docs/features/todos.md → Lists for every meeting): template items given to a person,
// and the "what to bring" push before a meeting. Worker helpers come in as `h` from worker.js (BRING_HELPERS), so this module has no imports.
//
// A list template's item may name people (o.to = [participant id]): every copy of the template gives them the item, as an
// organiser's assign would (a + by in their form_answers row), without an event or email. When the template's people change,
// copies follow: added people get it, removed ones lose it unless they ticked it done.

export const TO_MAX = 20;
const list = (x, k, qid) => (x[k] && Array.isArray(x[k][qid]) ? x[k][qid] : []);
function setMark(x, k, qid, oid, on) {
  const cur = list(x, k, qid).filter((o) => o !== oid);
  if (on) cur.push(oid);
  if (!x[k] || typeof x[k] !== 'object') x[k] = {};
  if (cur.length) x[k][qid] = cur; else delete x[k][qid];
  if (!Object.keys(x[k]).length) delete x[k];
}

// What changed in who an item is given to between two versions of a round's questions (template copies only):
// [{ qid, oid, add: [pid], drop: [pid] }].
export function tplAssignDiffs(before, after) {
  const old = new Map((before || []).filter((q) => q && q.type === 'signup').map((q) => [q.id, new Map((q.options || []).map((o) => [o.id, o.to || []]))]));
  const out = [];
  for (const q of after || []) {
    if (!q || q.type !== 'signup' || !(q.mtpl || q.tpl)) continue;
    const was = old.get(q.id) || new Map();
    for (const o of q.options || []) {
      const now = o.each ? [] : o.to || [], prev = was.get(o.id) || [];
      const add = now.filter((p) => !prev.includes(p)), drop = prev.filter((p) => !now.includes(p));
      if (add.length || drop.length) out.push({ qid: q.id, oid: o.id, add, drop });
    }
  }
  return out;
}

// Writes the diffs into round iid's form_answers (people not in the poll are skipped).
export async function applyTplAssigns(env, h, pollId, iid, diffs) {
  if (!diffs.length) return;
  const pids = [...new Set(diffs.flatMap((d) => [...d.add, ...d.drop]))];
  const { results: parts } = await env.DB.prepare(`SELECT id FROM participants WHERE poll_id = ? AND id IN (${pids.map(() => '?').join(',')})`).bind(pollId, ...pids).all();
  const ok = new Set(parts.map((p) => p.id));
  const { results } = await env.DB.prepare('SELECT id, participant_id, extra FROM form_answers WHERE instance_id = ?').bind(iid).all();
  const rows = new Map(results.map((r) => [r.participant_id, { id: r.id, x: h.parseExtra(r.extra), had: r.extra }]));
  const fresh = new Map();
  for (const d of diffs) {
    for (const pid of d.add) {
      if (!ok.has(pid)) continue;
      let r = rows.get(pid);
      if (!r) { r = { id: null, x: {} }; rows.set(pid, r); fresh.set(pid, r); }
      if (!list(r.x, 'a', d.qid).includes(d.oid)) { setMark(r.x, 'by', d.qid, d.oid, true); setMark(r.x, 'a', d.qid, d.oid, true); }
    }
    for (const pid of d.drop) {
      const r = rows.get(pid);
      if (!r || !list(r.x, 'by', d.qid).includes(d.oid) || list(r.x, 'done', d.qid).includes(d.oid)) continue; // their own pick, or done: stays
      for (const k of ['a', 'by', 'done']) setMark(r.x, k, d.qid, d.oid, false);
    }
  }
  const t = h.now(), raw = (v) => (Object.keys(v).length ? JSON.stringify(v) : null), stmts = [];
  for (const [pid, r] of rows) {
    if (fresh.has(pid)) { if (raw(r.x)) stmts.push(env.DB.prepare('INSERT INTO form_answers (id, poll_id, instance_id, participant_id, extra, edit_hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(h.randomId(12), pollId, iid, pid, raw(r.x), null, t, t)); }
    else if (raw(r.x) !== r.had) stmts.push(env.DB.prepare('UPDATE form_answers SET extra = ?, updated_at = ? WHERE id = ?').bind(raw(r.x), t, r.id));
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// What to bring: the hourly cron tells each person (account) what they still have to bring to a meeting that starts in the
// next BRING_LEAD hours: their items not ticked done and the Everyone items they haven't packed, from the lists linked to it.
// One `bring` event per person and meeting date (tagged = them; deduped by poll_events). Meeting times read as UTC wall clock.
export const BRING_LEAD = 6 * 3600e3;
export async function notifyBring(env, h, at = Date.now()) {
  const day = new Date(at).toISOString().slice(0, 10), next = new Date(at + 86400e3).toISOString().slice(0, 10);
  const { results: insts } = await env.DB.prepare(`SELECT id, poll_id, questions, meetings FROM instances
    WHERE questions LIKE '%"signup"%' AND (end_date >= ? OR meetings LIKE '%"repeat"%') LIMIT 300`).bind(day).all();
  let sent = 0;
  for (const inst of insts) {
    if (sent >= 60) break;
    const meetings = h.jsonList(inst.meetings), qs = h.questionsOf(inst).filter((q) => q.type === 'signup' && !q.closed && q.link && q.link.to === 'meetings');
    const due = []; // [{ m, d, qs }]
    for (const m of meetings) {
      if (m.proposed || m.cancelled) continue;
      const mqs = qs.filter((q) => (q.link.ids || []).includes(m.id));
      if (!mqs.length) continue;
      for (const d of [day, next]) {
        if (m.repeat ? !h.onRepeat(m, d) : m.date !== d) continue;
        const s = h.meetStartMs(m, d);
        if (s - BRING_LEAD <= at && at < s) due.push({ m, d, qs: mqs });
      }
    }
    if (!due.length) continue;
    const poll = await env.DB.prepare('SELECT * FROM polls WHERE id = ?').bind(inst.poll_id).first();
    if (!poll) continue;
    const [{ results: parts }, { results: rows }, { results: old }, { results: responses }] = await env.DB.batch([
      env.DB.prepare('SELECT id, user_id FROM participants WHERE poll_id = ? AND user_id IS NOT NULL').bind(poll.id),
      env.DB.prepare('SELECT participant_id, extra FROM form_answers WHERE instance_id = ?').bind(inst.id),
      env.DB.prepare("SELECT ref, tagged FROM poll_events WHERE poll_id = ? AND kind = 'bring'").bind(poll.id),
      env.DB.prepare('SELECT participant_id, entries FROM responses WHERE instance_id = ?').bind(inst.id)]);
    const done = new Set(old.map((e) => (h.parseJ(e.ref) || {}).k + '|' + e.tagged));
    const xs = rows.map((r) => ({ participant_id: r.participant_id, x: h.parseExtra(r.extra) }));
    for (const { m, d, qs: mqs } of due) {
      const k = m.id + ':' + d;
      for (const p of parts) {
        if (sent >= 60 || done.has(k + '|' + p.user_id)) continue;
        const x = (xs.find((r) => r.participant_id === p.id) || {}).x || {}, labels = [];
        for (const q of mqs) {
          if (!h.canAnswerAt(q, p, m, d, responses)) continue;
          const a = list(x, 'a', q.id), dn = list(x, 'done', q.id);
          for (const o of h.taskItems(q, xs)) if (!dn.includes(o.id) && (o.each || a.includes(o.id))) labels.push(o.label);
        }
        if (!labels.length) continue;
        done.add(k + '|' + p.user_id); sent++;
        await h.notifyEvent(env, poll, { kind: 'bring', iid: inst.id, name: labels.slice(0, 6).join(', ') + (labels.length > 6 ? ' …' : ''), tagged: [p.user_id],
          ref: JSON.stringify({ k, d, t: String(m.title || poll.title || '').slice(0, 80) }) });
      }
    }
  }
  return sent;
}
