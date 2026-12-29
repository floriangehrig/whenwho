// Change my answers in other polls from the poll I'm answering (docs/features/calendars-and-busy.md → Same time in another poll).
// Hours I gave two polls: the page asks what the other poll should say and sends it here after my answer was sent.
// Worker helpers come in as `h` from worker.js (OVERLAP_HELPERS), so this module has no imports.

const MAX_CHANGES = 400;
const parse = (s) => { try { return JSON.parse(s || '{}') || {}; } catch (e) { return {}; } };

// One day's answer with the given hours set to Maybe ('m') or not available ('x'). Only hours that are available or if needed
// change, so this never adds availability. offered = the day's hours; days = the poll only takes whole days.
export function lowerDay(v, hours, to, offered, days) {
  const map = new Map();
  if (v === 'y' || v === 'i' || v === 'm') offered.forEach((x) => map.set(x, v));
  else if (v && typeof v === 'object') for (const s of ['m', 'i', 'y']) (Array.isArray(v[s]) ? v[s] : []).forEach((x) => { if (offered.includes(x)) map.set(x, s); });
  const hit = (days ? offered : offered.filter((x) => hours.includes(x))).filter((x) => map.get(x) === 'y' || map.get(x) === 'i');
  if (!hit.length) return { changed: false, value: v };
  hit.forEach((x) => { if (to === 'm') map.set(x, 'm'); else map.delete(x); });
  if (!map.size) return { changed: true, value: null };
  for (const s of ['y', 'i', 'm']) if (offered.every((x) => map.get(x) === s)) return { changed: true, value: s };
  const pick = (s) => offered.filter((x) => map.get(x) === s), i = pick('i');
  return { changed: true, value: { y: pick('y'), ...(i.length ? { i } : {}), m: pick('m') } };
}

// PATCH /api/me/poll-busy { changes: [{ poll, iid, date, hours: [h], to: 'm' | 'x' }] } → { done: [poll id], failed: [{ poll, title, error }] }.
// Only my own answers, only in open rounds. One poll that can't be changed doesn't stop the others.
export async function changeOverlaps(request, env, ctx, h) {
  const user = h.requireUser(request), b = await h.body(request);
  if (!Array.isArray(b.changes) || !b.changes.length || b.changes.length > MAX_CHANGES) throw new h.HttpError(400, 'Invalid changes');
  const rounds = new Map();
  for (const c of b.changes) {
    if (!c || !h.ID_RE.test(c.poll || '') || !h.ID_RE.test(c.iid || '') || !h.isDate(c.date) || !['m', 'x'].includes(c.to)
      || !Array.isArray(c.hours) || !c.hours.length || !c.hours.every((x) => Number.isInteger(x) && x >= 0 && x < 24)) throw new h.HttpError(400, 'Invalid changes');
    const k = c.poll + '|' + c.iid; if (!rounds.has(k)) rounds.set(k, []); rounds.get(k).push(c);
  }
  const done = [], failed = [];
  for (const list of rounds.values()) {
    const { poll: pid, iid } = list[0]; let title = '';
    try {
      // The answer has to be mine as this account; only then is anything about the poll said (its title in an error).
      const r = await env.DB.prepare('SELECT r.* FROM responses r JOIN participants pa ON pa.id = r.participant_id WHERE r.poll_id = ? AND r.instance_id = ? AND pa.user_id = ? ORDER BY r.updated_at DESC LIMIT 1')
        .bind(pid, iid, user.id).first();
      if (!r) throw new h.HttpError(404, 'Response not found');
      const poll = await h.loadPoll(env, pid); title = poll.title;
      const inst = await h.loadInstance(env, pid, iid);
      if (h.effStatus(inst) !== 'open') throw new h.HttpError(409, 'This poll is closed');
      await h.requireInvited(env, poll, user, await h.isAdmin(request, env, poll, 'manage'), request);
      const pat = h.patternOf(poll), days = poll.answer_mode === 'days', en = parse(r.entries), fill = r.fill ? parse(r.fill) : null; let any = false;
      for (const c of list) {
        if (en[c.date] == null) continue;
        const x = lowerDay(en[c.date], c.hours, c.to, h.hoursOn(poll, pat, c.date), days); if (!x.changed) continue;
        any = true; if (x.value == null) delete en[c.date]; else en[c.date] = x.value;
        // Quick fill rules rebuild the answer: like a day changed by hand, this stays on top of them ('n' = cleared).
        if (fill && Array.isArray(fill.rules)) fill.over = { ...(fill.over || {}), [c.date]: x.value == null ? 'n' : x.value };
      }
      if (any) {
        const entries = JSON.stringify(en);
        const res = await env.DB.prepare('UPDATE responses SET entries = ?, fill = ?, saved = ?, updated_at = ? WHERE id = ? AND entries = ?')
          .bind(entries, fill ? JSON.stringify(fill) : r.fill, poll.kind === 'ongoing' ? h.pushSaved(r.saved, r.entries, r.updated_at) : r.saved, h.now(), r.id, r.entries).run();
        if (!res.meta.changes) throw new h.HttpError(409, 'Your answer was changed at the same time. Try again.');
        h.fireEvent(ctx, env, poll, { kind: 'answer_changed', iid, actor: user.id, name: r.name, ref: r.participant_id });
      }
      done.push(pid);
    } catch (e) {
      if (!(e instanceof h.HttpError)) console.error('overlap', e);
      failed.push({ poll: pid, title, error: e instanceof h.HttpError ? e.message : 'Something went wrong' });
    }
  }
  return h.json({ done, failed });
}
