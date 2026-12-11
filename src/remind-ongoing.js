// Remind people in an ongoing poll (docs/features/ongoing-polls.md → Remind): "Add new times" (their times stop before the
// newest weeks) and "Check older times" (entered a while ago; sending it asks "Still all right?" for everyone, like
// POST /recheck). The organiser picks people per reason and the way: auto (push where they get it, else email), push or email.
// Worker helpers come in as `h` from worker.js (REMIND_ONGOING_HELPERS), so this module has no imports.

export const FRESH_GAP_DAYS = 7;          // "new times" when someone's times end this many days or more before the round's end
const CHECK_AGE = 24 * 3600000;           // "older times" = saved more than a day ago
const GAP = 10 * 60000;                   // one send per poll per 10 minutes (like the other Remind)
const VIA = ['auto', 'push', 'mail'];
export const REMIND_KINDS = ['fresh', 'check'];

const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const parse = (s, def) => { try { const v = s ? JSON.parse(s) : def; return v ?? def; } catch (e) { return def; } };

// The last day someone gave an answer for (keys are "YYYY-MM-DD" or "YYYY-MM-DD…" for hours), or ''.
export function lastAnswered(entries) {
  let m = '';
  for (const [k, v] of Object.entries(parse(entries, {}))) { if (v == null || v === '' || (typeof v === 'object' && !Object.keys(v).length)) continue; const d = k.slice(0, 10); if (d > m) m = d; }
  return m;
}
// Why a person would be reminded: { fresh: first day without times | null, check: bool }.
export function reasonsFor(resp, inst, t, nowMs) {
  const end = inst.end_date, out = { fresh: null, check: false };
  if (!resp) { out.fresh = t; return out; }
  const last = lastAnswered(resp.entries);
  if (!last || last < addDays(end, -FRESH_GAP_DAYS)) out.fresh = last && last >= t ? addDays(last, 1) : t;
  out.check = !!last && last >= t && Date.parse(resp.updated_at) < nowMs - CHECK_AGE;
  return out;
}

// Everyone who could be reminded, with their reasons and how they can be reached.
async function targets(env, h, poll, inst) {
  const rows = (await h.participantRows(env, poll.id, inst.id)).filter((p) => !['admin', 'editor'].includes(p.role) && !(p.user_id && p.user_id === poll.owner_id));
  const { results: rs } = await env.DB.prepare('SELECT participant_id, entries, updated_at FROM responses WHERE instance_id = ?').bind(inst.id).all();
  const resp = new Map(rs.map((r) => [r.participant_id, r]));
  const mails = [...new Set(rows.filter((p) => !p.user_id && h.EMAIL_RE.test(p.mail_to)).map((p) => p.mail_to.toLowerCase()))], acct = new Map();
  if (mails.length) {
    const { results } = await env.DB.prepare('SELECT id, email FROM users WHERE email IN (SELECT value FROM json_each(?))').bind(JSON.stringify(mails)).all();
    for (const u of results) acct.set(u.email.toLowerCase(), u.id);
  }
  const t = h.today(), nowMs = Date.now(), mailOn = h.emailEnabled(env), out = [];
  for (const p of rows) {
    const r = reasonsFor(resp.get(p.id), inst, t, nowMs);
    if (!r.fresh && !r.check) continue;
    const uid = p.user_id || acct.get((p.mail_to || '').toLowerCase()) || null;
    out.push({ p, uid, ...r, mail: mailOn && h.EMAIL_RE.test(p.mail_to), push: false });
  }
  const push = await h.pushReach(env, poll, [...new Set(out.map((x) => x.uid).filter(Boolean))]);
  for (const x of out) x.push = !!x.uid && push.has(x.uid);
  return out;
}
const chOf = (x, via) => (via === 'mail' ? (x.mail ? 'mail' : null) : via === 'push' ? (x.push ? 'push' : null) : x.push ? 'push' : x.mail ? 'mail' : null);

// GET  /api/polls/:id/remind-ongoing — { fresh: [{ id, name, from, push, mail }], check: [...], mail, push }
// POST /api/polls/:id/remind-ongoing { kinds, pick: { fresh: [pid], check: [pid] }, via, message }
export async function remindOngoing(request, env, h, url, id, preview) {
  const poll = await h.loadPoll(env, id);
  await h.requireAdmin(request, env, poll, 'manage');
  if (poll.kind !== 'ongoing') throw new h.HttpError(400, 'Only ongoing polls ask this');
  const inst = await h.rollOngoing(env, poll);
  if (!inst) throw new h.HttpError(404, 'Not found');
  const all = await targets(env, h, poll, inst);
  const view = (x) => ({ id: x.p.id, name: x.p.name, from: x.fresh, push: x.push, mail: x.mail });
  if (preview) return h.json({ fresh: all.filter((x) => x.fresh).map(view), check: all.filter((x) => x.check).map(view), mail: h.emailEnabled(env), push: h.pushOn(env) });
  await h.adoptLang(request, env, poll);
  const b = await h.body(request);
  const message = h.str(b.message, 1000, 'Message'), via = VIA.includes(b.via) ? b.via : 'auto';
  const kinds = Array.isArray(b.kinds) ? REMIND_KINDS.filter((k) => b.kinds.includes(k)) : [];
  if (!kinds.length) throw new h.HttpError(400, 'Pick what to remind about');
  const pick = {};
  for (const k of kinds) pick[k] = new Set(Array.isArray(b.pick && b.pick[k]) ? b.pick[k].map(String) : all.filter((x) => x[k]).map((x) => x.p.id));
  const sel = all.map((x) => ({ ...x, kinds: kinds.filter((k) => x[k] && pick[k].has(x.p.id)) })).filter((x) => x.kinds.length);
  if (!sel.length) throw new h.HttpError(400, 'Pick at least one person');
  const key = 'o:' + id;
  if (await env.DB.prepare("SELECT 1 FROM login_attempts WHERE ip = ? AND kind = 'oremind' AND at > ? LIMIT 1").bind(key, new Date(Date.now() - GAP).toISOString()).first())
    throw new h.HttpError(429, 'A reminder was just sent. Try again in a few minutes.');
  const user = h.userOf(request) || {}, base = h.siteUrl(env, url.origin);
  if (kinds.includes('check')) {
    const at = h.now();
    await env.DB.prepare('UPDATE polls SET recheck_at = ?, updated_at = ? WHERE id = ?').bind(at, at, id).run();
  }
  // People with the same reasons (and first day) get the same text, so one event / one mail call per group.
  const out = { pushed: 0, emailed: 0, missing: [] }, push = new Map(), mail = new Map(), seen = new Set();
  for (const x of sel) {
    if (x.uid && (x.uid === user.id || seen.has(x.uid))) continue;
    if (x.uid) seen.add(x.uid);
    const ch = chOf(x, via), sig = x.kinds.join(',') + '|' + (x.kinds.includes('fresh') ? x.fresh : '');
    const m = ch === 'push' ? push : ch === 'mail' ? mail : null;
    if (!m) { out.missing.push(x.p.name); continue; }
    if (!m.has(sig)) m.set(sig, []);
    m.get(sig).push(x);
  }
  for (const xs of push.values()) {
    const x = xs[0];
    await h.notifyEvent(env, poll, { kind: 'ongoing_remind', iid: inst.id, actor: user.id || null, name: user.name || '', tagged: xs.map((y) => y.uid),
      ref: JSON.stringify({ k: x.kinds, f: x.kinds.includes('fresh') ? x.fresh : '', t: h.now(), m: message.slice(0, 300) }), push: () => ({ url: `/?p=${poll.id}` }) });
    out.pushed += xs.length;
  }
  for (const xs of mail.values()) {
    const x = xs[0], link = `${base}/?p=${poll.id}`;
    const { subject, text, html } = ongoingRemindMail(poll, user.name || '', { kinds: x.kinds, from: x.fresh, message, link }, h);
    const personal = await h.personalLinks(env, poll, xs.map((y) => y.p)), links = new Map(), greet = new Map();
    for (const y of xs) { const e = y.p.mail_to.toLowerCase(), pl = personal.get(e); links.set(e, pl || link); greet.set(e, firstName(y.p.name)); }
    out.emailed += await h.sendMail(env, poll, { kind: 'reminder', to: xs.map((y) => y.p.mail_to), subject, text, html, quota: true, links, greet, pitch: 'compact' });
  }
  if (out.pushed || out.emailed) await h.recordFail(env, request, 'oremind', key);
  return h.json({ ok: true, ...out });
}

const firstName = (n) => String(n || '').trim().split(/\s+/)[0].slice(0, 40);
// "5. Jan." / "5 Jan" (push) and "5. Januar" / "5 January" (email).
export const dayShort = (d, lang) => new Date(d + 'T00:00:00Z').toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dayLong = (d, lang) => new Date(d + 'T00:00:00Z').toLocaleDateString(lang === 'de' ? 'de-DE' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

// The push / bell line. ref = { k: kinds, f: first day without times }.
export function ongoingRemindText(name, r, lang) {
  const de = lang === 'de', n = name || (de ? 'Die Organisation' : 'The organiser'), k = r.k || [];
  const fresh = k.includes('fresh'), check = k.includes('check');
  if (fresh && check) return de ? `${n} plant die nächsten Treffen. Trag neue Zeiten ein und schau, ob die alten noch passen.` : `${n} is planning the next meetups. Add new times and check your old ones still work.`;
  if (check) return de ? `Passen deine Zeiten noch? ${n} fragt kurz nach. Wenn ja, reicht ein Tipp.` : `Do your times still work? ${n} is checking in. If so, one tap is enough.`;
  const from = r.f ? dayShort(r.f, de ? 'de' : 'en') : '';
  return de ? `${n} plant die nächsten Treffen. Wann hast du${from ? ` ab ${from}` : ''} Zeit?` : `${n} is planning the next meetups. When are you free${from ? ` from ${from}` : ''}?`;
}

// The email: "Hi Lea," (sendMail puts each person's first name in for GREET), what's missing, the note, one button, thanks.
export const GREET = '\u0001';
export function ongoingRemindMail(poll, name, { kinds, from, message = '', link }, h) {
  const de = poll.lang === 'de', title = poll.title, n = name || (de ? 'die Organisation' : 'the organiser'), N = name || (de ? 'Die Organisation' : 'The organiser');
  const fresh = kinds.includes('fresh'), check = kinds.includes('check'), day = from ? dayLong(from, de ? 'de' : 'en') : '';
  const L = de ? {
    subject: fresh ? `${N} fragt: Wann hast du Zeit?` : 'Passen deine Zeiten noch?',
    hi: `Hallo${GREET},`,
    fresh: `${N} plant die nächsten Treffen für „${title}“. Für die Zeit ab ${day} fehlen noch deine Zeiten.`,
    checkOnly: `ein paar deiner Zeiten für „${title}“ hast du vor einer Weile eingetragen. ${N} möchte wissen, ob sie noch stimmen. Wenn ja, tipp einfach auf Bestätigen.`,
    checkToo: 'Und ein paar deiner Zeiten hast du vor einer Weile eingetragen. Wenn sie noch stimmen, tipp einfach auf Bestätigen.',
    button: fresh ? 'Zeiten eintragen' : 'Zeiten ansehen', orLink: 'Oder öffne diesen Link:', thanks: 'Danke dir!',
    foot: `Du bekommst diese E-Mail, weil du bei „${title}“ dabei bist. Antworte einfach, dann landet es bei ${n}.`,
  } : {
    subject: fresh ? `${N} asks: when are you free?` : 'Do your times still work?',
    hi: `Hi${GREET},`,
    fresh: `${N} is planning the next meetups for “${title}”. Your times from ${day} are still missing.`,
    checkOnly: `you entered some of your times for “${title}” a while ago. ${N} wants to know if they still work. If they do, just tap Confirm.`,
    checkToo: 'And you entered some of your times a while ago. If they still work, just tap Confirm.',
    button: fresh ? 'Add my times' : 'See my times', orLink: 'Or open this link:', thanks: 'Thanks!',
    foot: `You’re getting this because you’re in “${title}”. Just reply and it goes to ${n}.`,
  };
  const lead = fresh ? L.fresh : L.checkOnly, after = fresh && check ? L.checkToo : '';
  const quote = message ? (de ? `„${message}“` : `“${message}”`) : '';
  const text = [L.hi, '', lead, quote ? `\n${quote}` : null, '', link, after ? `\n${after}` : null, '', `${L.thanks}\n${name || ''}`.trim()]
    .filter((x) => x !== null).join('\n') + `\n\n—\n${L.foot}`;
  const html = h.mailBlocks({ intro: [L.hi, lead], boxes: [quote && { body: quote, tone: 'note' }], button: { href: link, label: L.button }, orLink: L.orLink,
    after: [after, L.thanks, name].filter(Boolean), pitchSlot: true, foot: L.foot });
  return { subject: L.subject, text, html };
}
