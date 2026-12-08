// Costs tab: what people paid for the group, split among the people it was for, and the fewest payments that settle
// everyone. Only keeps track of who owes whom: no money moves through when-who. See docs/features/costs.md.
// Worker helpers come in as `h` from route() in worker.js (COST_HELPERS), so this module has no imports.

export const COSTS_PER_POLL = 500, AMOUNT_MAX = 100_000_000, SPLIT_MAX = 200, SHARE_MAX = 100, COST_TITLE_MAX = 120;
export const COST_MODES = ['equal', 'shares', 'exact'];
// The shared kitty: a pseudo-party that can stand where a person id goes. Money put in is a row kind 'in' (paid_by = who put it
// in, split = [{ p: 'kitty', w: amount }]); a cost can be paid by 'kitty'; a 'pay' can go to or from it (sharing out / topping up).
// "From the kitty first": a cost paid by a person can carry { p: 'kitty', c: X } in its split: whoever paid takes X back out of the
// kitty right away (the kitty's balance goes up by X, the payer's down by X). It is not a share: the whole amount is still split.
export const KITTY = 'kitty';
const CUR_RE = /^[A-Z]{3}$/, DATE_RE = /^\d{4}-\d{2}-\d{2}$/, CID_RE = /^[A-Za-z0-9]{6,24}$/;

// ---------- the money maths (pure, exported for tests) ----------
// Who owes what of one cost: Map pid -> minor units. equal / shares split by weight; the cents that don't divide go one
// each to the people with the largest remainders (ties: participant id order), so the shares always add up to the amount.
// The same person listed twice (after a merge) is counted once per entry. A payment ('pay') and money put into the kitty
// ('in') are exact: all of it is the receiver's.
export const coverOf = (c) => ((Array.isArray(c.split) && c.kind !== 'pay' && c.kind !== 'in' && c.split.find((s) => s.p === KITTY && s.c)) || {}).c || 0;
export function sharesOf(c) {
  const out = new Map(), add = (p, v) => out.set(p, (out.get(p) || 0) + v);
  const split = (Array.isArray(c.split) ? c.split : []).filter((s) => !s.c); // the kitty cover is not a share
  if (!split.length) return out;
  if (c.mode === 'exact' || c.kind === 'pay' || c.kind === 'in') { for (const s of split) add(s.p, s.w); return out; }
  const ws = split.map((s) => ({ p: s.p, w: c.mode === 'shares' ? s.w : 1 }));
  const W = ws.reduce((a, s) => a + s.w, 0);
  const parts = ws.map((s) => ({ p: s.p, v: Math.floor((c.amount * s.w) / W), r: (c.amount * s.w) % W }));
  let left = c.amount - parts.reduce((a, s) => a + s.v, 0);
  for (const s of [...parts].sort((a, b) => b.r - a.r || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0))) { if (left <= 0) break; s.v += 1; left -= 1; }
  for (const s of parts) add(s.p, s.v);
  return out;
}
// Net per currency and person: paid minus share. { EUR: { pid: cents } }; everyone in a currency adds up to 0.
export function balancesOf(costs) {
  const out = {};
  for (const c of costs) {
    const b = out[c.currency] || (out[c.currency] = {});
    b[c.paid_by] = (b[c.paid_by] || 0) + c.amount;
    for (const [p, v] of sharesOf(c)) b[p] = (b[p] || 0) - v;
    const k = coverOf(c); // taken back out of the kitty by whoever paid
    if (k) { b[KITTY] = (b[KITTY] || 0) + k; b[c.paid_by] -= k; }
  }
  return out;
}
// The fewest payments that make everyone even, per currency: first people who owe exactly what someone else gets, then the
// biggest debt to the biggest credit. At most (people - 1) payments. [{ from, to, amount, currency }]
export function settleUp(balances) {
  const out = [];
  for (const cur of Object.keys(balances).sort()) {
    const byP = (a, b) => (a.p < b.p ? -1 : a.p > b.p ? 1 : 0);
    let debt = Object.entries(balances[cur]).filter(([, v]) => v < 0).map(([p, v]) => ({ p, v: -v })).sort(byP);
    let cred = Object.entries(balances[cur]).filter(([, v]) => v > 0).map(([p, v]) => ({ p, v })).sort(byP);
    for (const d of debt) {
      const c = cred.find((x) => x.v === d.v);
      if (c) { out.push({ from: d.p, to: c.p, amount: d.v, currency: cur }); d.v = 0; c.v = 0; }
    }
    debt = debt.filter((x) => x.v); cred = cred.filter((x) => x.v);
    while (debt.length && cred.length) {
      debt.sort((a, b) => b.v - a.v || byP(a, b)); cred.sort((a, b) => b.v - a.v || byP(a, b));
      const d = debt[0], c = cred[0], v = Math.min(d.v, c.v);
      out.push({ from: d.p, to: c.p, amount: v, currency: cur });
      d.v -= v; c.v -= v;
      debt = debt.filter((x) => x.v); cred = cred.filter((x) => x.v);
    }
  }
  return out;
}

// ---------- access ----------
// The caller's person in this poll: their account's row, their personal link, or a guest answer they hold the edit key of (rid).
async function callerPart(request, env, poll, rid, h) {
  const user = h.userOf(request);
  if (user) return h.accountParticipant(env, poll.id, user.id);
  const person = await h.personByKey(request, env, poll.id);
  if (person) return person;
  if (rid && h.ID_RE.test(rid)) {
    const r = await env.DB.prepare('SELECT * FROM responses WHERE id = ? AND poll_id = ?').bind(rid, poll.id).first();
    if (r && r.participant_id && await h.canEditResponse(request, env, r, { byName: false }))
      return env.DB.prepare('SELECT * FROM participants WHERE id = ? AND poll_id = ?').bind(r.participant_id, poll.id).first();
  }
  return null;
}
// Read: whoever can open the poll. Write: organisers (cap 'edit'), or someone in the poll, unless the poll hides answers.
// Organisers change any cost; the others only costs they entered or paid.
async function access(request, env, id, rid, h) {
  const poll = await h.loadPoll(env, id);
  const editor = await h.isAdmin(request, env, poll, 'edit');
  if (!(await h.isAdmin(request, env, poll))) await h.checkPassword(env, request, poll);
  const user = h.userOf(request);
  await h.requireInvited(env, poll, user, editor, request);
  const me = await callerPart(request, env, poll, rid, h);
  const full = editor || !poll.hide_results; // may see everyone's costs
  return { poll, user, editor, me, full, can: editor || (!!me && !poll.hide_results) };
}
const rowOut = (r) => ({ id: r.id, kind: r.kind, title: r.title, amount: r.amount, currency: r.currency, paidBy: r.paid_by, mode: r.mode,
  split: h_json(r.split), on: r.spent_on || null, round: r.instance_id || null, by: r.created_by || null, at: r.created_at });
function h_json(s) { try { const v = JSON.parse(s); return Array.isArray(v) ? v : []; } catch { return []; } }
const asCost = (r) => ({ ...r, split: h_json(r.split) });
const loadCosts = async (env, id) => (await env.DB.prepare('SELECT * FROM expenses WHERE poll_id = ? ORDER BY COALESCE(spent_on, substr(created_at, 1, 10)) DESC, created_at DESC').bind(id).all()).results;
const touchPoll = (env, id, at) => env.DB.prepare('UPDATE polls SET updated_at = ? WHERE id = ?').bind(at, id);

// GET /api/polls/:id/costs?rid= → { costs, people, rids, balances, settle, me, can, editor }
async function listCosts(request, env, url, id, h) {
  const a = await access(request, env, id, url.searchParams.get('rid'), h);
  const rows = await loadCosts(env, id);
  const balances = balancesOf(rows.map(asCost)), settle = settleUp(balances);
  const { results: ps } = await env.DB.prepare(`SELECT p.id, p.name, p.user_id, p.pay_note, u.name AS uname FROM participants p LEFT JOIN users u ON u.id = p.user_id
    WHERE p.poll_id = ? ORDER BY p.created_at`).bind(id).all();
  let costs = rows, people = ps, bal = balances, st = settle;
  if (!a.full) { // answers hidden from others: only the costs I'm in, my own balance and my own payments
    const mine = (r) => a.me && (r.paid_by === a.me.id || h_json(r.split).some((s) => s.p === a.me.id));
    costs = rows.filter(mine);
    const seen = new Set(costs.flatMap((r) => [r.paid_by, ...h_json(r.split).map((s) => s.p)]));
    if (a.me) seen.add(a.me.id);
    people = ps.filter((p) => seen.has(p.id));
    // My own balance, plus the kitty's (what's left in it is everyone's business).
    bal = Object.fromEntries(Object.entries(balances).map(([c, b]) => [c, Object.fromEntries(Object.entries(b).filter(([p]) => (a.me && p === a.me.id) || p === KITTY))]));
    st = settle.filter((s) => a.me && (s.from === a.me.id || s.to === a.me.id));
  }
  // Answer ids -> person (any round), so the page can pre-select the people of a meeting.
  const { results: rs } = a.full ? await env.DB.prepare('SELECT id, participant_id FROM responses WHERE poll_id = ? AND participant_id IS NOT NULL').bind(id).all() : { results: [] };
  return h.json({ costs: costs.map(rowOut), people: people.map((p) => ({ id: p.id, name: p.name || '', account: !!p.user_id, ...(p.pay_note ? { pay: p.pay_note } : {}) })),
    rids: Object.fromEntries(rs.map((r) => [r.id, r.participant_id])), balances: bal, settle: st,
    me: a.me ? a.me.id : null, can: a.can, editor: a.editor });
}

// Validates a cost: { kind?, title, amount, currency, paidBy, mode, split: [{ p, w? }], on?, round? }.
// kind 'in' (money into the kitty) needs only amount, currency and paidBy: its split is always the kitty.
async function costFields(env, id, b, h) {
  const kind = b.kind === 'pay' || b.kind === 'in' ? b.kind : 'cost';
  const title = kind === 'cost' ? h.str(b.title, COST_TITLE_MAX, 'What for', true) : '';
  const amount = h.int(b.amount, 1, AMOUNT_MAX, 'Amount');
  const currency = typeof b.currency === 'string' && CUR_RE.test(b.currency) ? b.currency : null;
  if (!currency) throw new h.HttpError(400, 'Invalid currency');
  const mode = kind === 'cost' ? (b.mode == null ? 'equal' : b.mode) : 'exact';
  if (!COST_MODES.includes(mode)) throw new h.HttpError(400, 'Invalid split');
  if (kind === 'in') b = { ...b, split: [{ p: KITTY, w: amount }] };
  if (!Array.isArray(b.split) || !b.split.length) throw new h.HttpError(400, 'Pick who it is split among');
  if (b.split.length > SPLIT_MAX) throw new h.HttpError(400, `Split among up to ${SPLIT_MAX} people`);
  const { results: ps } = await env.DB.prepare('SELECT id FROM participants WHERE poll_id = ?').bind(id).all();
  const ids = new Set(ps.map((p) => p.id)), seen = new Set();
  // Where the kitty may stand: paying a cost, receiving money put in, either side of a payment (not both).
  const payerOk = (p) => ids.has(p) || (p === KITTY && kind !== 'in');
  const inSplitOk = (p) => ids.has(p) ? kind !== 'in' : p === KITTY && kind !== 'cost';
  const paidBy = typeof b.paidBy === 'string' && payerOk(b.paidBy) ? b.paidBy : null;
  if (!paidBy) throw new h.HttpError(400, 'Pick who paid');
  // From the kitty first: at most one { p: 'kitty', c: X } on a cost a person paid, 1 ≤ X ≤ amount.
  const cv = kind === 'cost' ? b.split.filter((s) => s && s.p === KITTY) : [];
  if (cv.length > 1 || (cv.length && (paidBy === KITTY || cv[0].c == null))) throw new h.HttpError(400, 'The kitty can pay a cost, not share in it');
  const cover = cv.length ? h.int(cv[0].c, 1, amount, 'From the kitty') : 0;
  if (cv.length && b.split.length === 1) throw new h.HttpError(400, 'Pick who it is split among');
  const split = b.split.filter((s) => !(kind === 'cost' && s && s.p === KITTY)).map((s) => {
    const p = s && typeof s.p === 'string' && inSplitOk(s.p) ? s.p : null;
    if (!p) throw new h.HttpError(404, 'Person not found');
    if (seen.has(p)) throw new h.HttpError(400, 'Someone is in the split twice');
    seen.add(p);
    if (mode === 'equal') return { p };
    if (mode === 'shares') return { p, w: h.int(s.w, 1, SHARE_MAX, 'Shares') };
    return { p, w: h.int(s.w, 0, AMOUNT_MAX, 'Amount') };
  });
  if (cover) split.push({ p: KITTY, c: cover });
  if (mode === 'exact' && split.filter((s) => !s.c).reduce((a, s) => a + s.w, 0) !== amount) throw new h.HttpError(400, 'The amounts must add up to the total');
  if (kind === 'pay' && (split.length !== 1 || split[0].p === paidBy)) throw new h.HttpError(400, 'A payment goes to one other person');
  if (kind === 'pay' && paidBy === KITTY && split[0].p === KITTY) throw new h.HttpError(400, 'A payment goes to one other person');
  if (b.on != null && b.on !== '' && !(typeof b.on === 'string' && DATE_RE.test(b.on) && h.isDate(b.on))) throw new h.HttpError(400, 'Invalid date');
  let round = null;
  if (b.round != null && b.round !== '') {
    round = typeof b.round === 'string' && h.ID_RE.test(b.round) ? await env.DB.prepare('SELECT id FROM instances WHERE id = ? AND poll_id = ?').bind(b.round, id).first('id') : null;
    if (!round) throw new h.HttpError(404, 'Round not found');
  }
  return { kind, title, amount, currency, paidBy, mode, split, on: b.on || null, round };
}
const mayChange = (a, r) => a.editor || (a.can && a.me && (r.created_by === a.me.id || r.paid_by === a.me.id));

async function addCost(request, env, ctx, id, h) {
  const b = await h.body(request);
  const a = await access(request, env, id, b.rid, h);
  if (!a.can) throw new h.HttpError(403, a.poll.hide_results ? 'Only organisers can add costs in this poll' : 'Answer the poll first to add costs', { code: 'cost_who' });
  // Money into the kitty for several people at once ("everyone puts in €75"): each: [pid…], one 'in' row per person.
  const each = b.kind === 'in' && Array.isArray(b.each) ? b.each : null;
  if (each && (!each.length || each.length > SPLIT_MAX || new Set(each).size !== each.length)) throw new h.HttpError(400, 'Pick who puts money in');
  const fs = [];
  for (const p of each || [b.paidBy]) fs.push(await costFields(env, id, { ...b, paidBy: p }, h));
  for (const f of fs) {
    // Someone who isn't an organiser enters costs that involve themselves (they paid or a payment they made / got),
    // and puts money into the kitty only for themselves.
    if (!a.editor && f.kind === 'pay' && f.paidBy !== a.me.id && f.split[0].p !== a.me.id) throw new h.HttpError(403, 'Only organisers can record other people’s payments');
    if (!a.editor && f.kind === 'in' && f.paidBy !== a.me.id) throw new h.HttpError(403, 'Only organisers can record what others put in');
  }
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM expenses WHERE poll_id = ?').bind(id).first('n');
  if (n + fs.length > COSTS_PER_POLL) throw new h.HttpError(400, `A poll can have at most ${COSTS_PER_POLL} costs`);
  const at = h.now(), cids = fs.map(() => h.randomId(12));
  await env.DB.batch([
    ...fs.map((f, i) => env.DB.prepare(`INSERT INTO expenses (id, poll_id, instance_id, kind, title, amount, currency, paid_by, mode, split, spent_on, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(cids[i], id, f.round, f.kind, f.title, f.amount, f.currency, f.paidBy, f.mode,
      JSON.stringify(f.split), f.on, a.me ? a.me.id : null, at, at)),
    touchPoll(env, id, at),
  ]);
  const f = fs[0], cid = cids[0];
  if (f.kind === 'cost') {
    const name = a.me ? a.me.name : a.user ? a.user.name : '';
    h.fireEvent(ctx, env, a.poll, { kind: 'cost_added', actor: a.user && a.user.id, name, ref: JSON.stringify({ t: f.title.slice(0, 80), a: f.amount, c: f.currency }) });
  }
  return h.json({ ok: true, n: fs.length, cost: rowOut(await env.DB.prepare('SELECT * FROM expenses WHERE id = ?').bind(cid).first()) }, 201);
}
async function loadCost(env, id, cid, h) {
  const r = CID_RE.test(cid || '') && await env.DB.prepare('SELECT * FROM expenses WHERE id = ? AND poll_id = ?').bind(cid, id).first();
  if (!r) throw new h.HttpError(404, 'Cost not found');
  return r;
}
async function editCost(request, env, id, cid, h) {
  const b = await h.body(request);
  const a = await access(request, env, id, b.rid, h);
  const r = await loadCost(env, id, cid, h);
  if (!mayChange(a, r)) throw new h.HttpError(403, 'Only organisers and whoever entered it can change this');
  const f = await costFields(env, id, { ...b, kind: r.kind }, h);
  const at = h.now();
  await env.DB.batch([
    env.DB.prepare('UPDATE expenses SET instance_id = ?, title = ?, amount = ?, currency = ?, paid_by = ?, mode = ?, split = ?, spent_on = ?, updated_at = ? WHERE id = ?')
      .bind(f.round, f.title, f.amount, f.currency, f.paidBy, f.mode, JSON.stringify(f.split), f.on, at, cid),
    touchPoll(env, id, at),
  ]);
  return h.json({ ok: true, cost: rowOut(await env.DB.prepare('SELECT * FROM expenses WHERE id = ?').bind(cid).first()) });
}
async function deleteCost(request, env, url, id, cid, h) {
  const a = await access(request, env, id, url.searchParams.get('rid'), h);
  const r = await loadCost(env, id, cid, h);
  if (!mayChange(a, r) && !(r.kind === 'pay' && a.me && h_json(r.split).some((s) => s.p === a.me.id))) throw new h.HttpError(403, 'Only organisers and whoever entered it can delete this');
  await env.DB.batch([env.DB.prepare('DELETE FROM expenses WHERE id = ?').bind(cid), touchPoll(env, id, h.now())]);
  return h.json({ ok: true });
}

// ---------- how to pay me ----------
// PUT /api/polls/:id/costs/pay { rid?, note } — the caller's own "how to pay me" in this poll (a PayPal.me link, bank details).
// Only ever your own: nobody can put a payment link next to someone else's name. Empty clears it.
export const PAY_NOTE_MAX = 200;
async function setPayNote(request, env, id, h) {
  const b = await h.body(request);
  const a = await access(request, env, id, b.rid, h);
  if (!a.me) throw new h.HttpError(403, 'Answer the poll first');
  const note = h.str(typeof b.note === 'string' ? b.note.replace(/[\u0000-\u001f\u007f]+/g, ' ') : b.note, PAY_NOTE_MAX, 'How to pay you');
  await env.DB.prepare('UPDATE participants SET pay_note = ? WHERE id = ?').bind(note || null, a.me.id).run();
  return h.json({ pay: note });
}

// ---------- reminders ----------
// POST /api/polls/:id/costs/remind { rid?, from } — reminds one person of the settle-up payments they still owe.
// Organisers remind about all of them; anyone else only about the ones owed to themselves. Accounts (also a guest row whose
// address has one) get a cost_remind event (push / bell, type questions, tagged = them); guests with an address an email with
// their personal link. Once a day per person per poll (login_attempts kind 'cremind'). Nothing is sent to the kitty.
export const COST_REMIND_GAP = 20 * 3600e3;
async function remindCost(request, env, url, id, h) {
  const b = await h.body(request);
  const a = await access(request, env, id, b.rid, h);
  const from = typeof b.from === 'string' ? b.from : '';
  if (!a.editor && !(a.can && a.me)) throw new h.HttpError(403, 'Only organisers and whoever is owed can send a reminder');
  if (!from || from === KITTY || (a.me && from === a.me.id)) throw new h.HttpError(400, 'Nothing to remind about');
  const settle = settleUp(balancesOf((await loadCosts(env, id)).map(asCost)));
  const owed = settle.filter((s) => s.from === from && s.to !== KITTY && (a.editor || s.to === a.me.id));
  if (!owed.length) throw new h.HttpError(400, 'Nothing to remind about');
  if (a.editor) await h.adoptLang(request, env, a.poll); // like the other reminders: the organiser's language for the poll's emails
  const p = (await h.participantRows(env, id, null)).find((x) => x.id === from);
  if (!p) throw new h.HttpError(404, 'Person not found');
  const key = `c:${id}:${from}`;
  if (await env.DB.prepare("SELECT 1 FROM login_attempts WHERE ip = ? AND kind = 'cremind' AND at > ? LIMIT 1").bind(key, new Date(Date.now() - COST_REMIND_GAP).toISOString()).first())
    throw new h.HttpError(429, 'They were reminded today already');
  const ps = await env.DB.prepare('SELECT id, name, pay_note FROM participants WHERE poll_id = ?').bind(id).all();
  const names = Object.fromEntries(ps.results.map((x) => [x.id, x.name || '?'])), pays = Object.fromEntries(ps.results.map((x) => [x.id, x.pay_note || '']));
  const user = h.userOf(request) || {}, name = (a.me && a.me.name) || user.name || '';
  const lines = owed.map((s) => ({ to: names[s.to] || '?', a: s.amount, c: s.currency, ...(pays[s.to] ? { n: pays[s.to] } : {}) })).slice(0, 20);
  let uid = p.user_id || null;
  if (!uid && h.EMAIL_RE.test(p.mail_to)) uid = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(p.mail_to.toLowerCase()).first('id');
  let via = '';
  if (uid) {
    await h.notifyEvent(env, a.poll, { kind: 'cost_remind', actor: user.id || null, name, tagged: [uid], ref: JSON.stringify({ l: lines, t: h.now() }) });
    via = 'push';
  } else if (h.EMAIL_RE.test(p.mail_to) && h.emailEnabled(env)) {
    const link = `${h.siteUrl(env, url.origin)}/?p=${id}`, pl = (await h.personalLinks(env, a.poll, [p])).get(p.mail_to.toLowerCase());
    const mail = costMail(a.poll, name, lines, link, h); // plain link: sendMail swaps in the person's own, with the tab
    const sent = await h.sendMail(env, a.poll, { kind: 'reminder', to: [p.mail_to], ...mail, quota: true, pitch: 'compact',
      links: new Map([[p.mail_to.toLowerCase(), pl ? pl.replace('#', '&tab=costs#') : link + '&tab=costs']]) });
    if (sent) via = 'email';
  }
  if (!via) return h.json({ ok: false, reach: false });
  await h.recordFail(env, request, 'cremind', key);
  return h.json({ ok: true, via });
}
// "Ben reminds you: you still owe Ben €53.10." in the poll's language (amounts as money text).
export function costLines(lines, lang, money) {
  const de = lang === 'de';
  return lines.map((l) => (de ? `${money(l.a, l.c, lang)} an ${l.to}` : `${money(l.a, l.c, lang)} to ${l.to}`));
}
// "Ben: paypal.me/ben", once per person who gets money and said how to pay them.
export function payLines(lines) {
  const seen = new Map();
  for (const l of lines) if (l.n && !seen.has(l.to)) seen.set(l.to, l.n);
  return [...seen].map(([to, n]) => `${to}: ${n}`).join('\n');
}
function costMail(poll, name, lines, link, h) {
  const de = poll.lang === 'de', title = poll.title, who = name || (de ? 'Die Organisation' : 'The organiser');
  const items = costLines(lines, poll.lang, h.moneyText);
  const how = payLines(lines);
  const L = de ? {
    subject: `Erinnerung: Ausgleichen bei „${title}“`, intro: `${who} erinnert dich an „${title}“. Du schuldest noch:`, button: 'Kosten ansehen', orLink: 'Oder öffne diesen Link:',
    after: 'Hast du schon bezahlt? Dann markiere die Zahlung im Kosten-Tab als bezahlt.', how: 'So bezahlst du',
    foot: `Du bekommst diese E-Mail, weil du bei dieser when-who-Umfrage dabei bist. when-who überweist kein Geld, es hält nur fest, wer wem was schuldet.`,
  } : {
    subject: `Reminder: settle up for “${title}”`, intro: `${who} reminds you about “${title}”. You still owe:`, button: 'See the costs', orLink: 'Or open this link:',
    after: 'Already paid? Then mark it as paid in the Costs tab.', how: 'How to pay',
    foot: `You're getting this because you're in this when-who poll. when-who moves no money, it only keeps track of who owes what.`,
  };
  const text = [L.intro, ...items.map((s) => `• ${s}`), '', ...(how ? [`${L.how}:`, how, ''] : []), L.after, '', link].join('\n') + `\n\n—\n${L.foot}`;
  const html = h.mailBlocks({ title, icon: poll.icon, intro: L.intro, facts: items.map((s) => ['•', s]), boxes: how ? [{ label: L.how, body: how }] : [], after: L.after,
    button: { href: link, label: L.button }, orLink: L.orLink, pitchSlot: true, foot: L.foot });
  return { subject: L.subject, text, html };
}

// /api/polls/:id/costs[/:cid]
export async function costsRoute(request, env, ctx, url, id, b, c, h) {
  const m = request.method;
  if (!c && b === 'remind' && m === 'POST') return remindCost(request, env, url, id, h);
  if (!c && b === 'pay' && m === 'PUT') return setPayNote(request, env, id, h);
  if (!c && !b && m === 'GET') return listCosts(request, env, url, id, h);
  if (!c && !b && m === 'POST') return addCost(request, env, ctx, id, h);
  if (!c && b && m === 'PUT') return editCost(request, env, id, b, h);
  if (!c && b && m === 'DELETE') return deleteCost(request, env, url, id, b, h);
  throw new h.HttpError(404, 'Not found');
}

// Merging two people (worker mergeInto): their costs and their places in splits move over.
export const costMergeStmts = (env, src, dst) => [
  env.DB.prepare('UPDATE expenses SET paid_by = ? WHERE paid_by = ?').bind(dst, src),
  env.DB.prepare('UPDATE expenses SET created_by = ? WHERE created_by = ?').bind(dst, src),
  env.DB.prepare(`UPDATE expenses SET split = REPLACE(split, '"p":"' || ?1 || '"', '"p":"' || ?2 || '"') WHERE instr(split, '"p":"' || ?1 || '"') > 0`).bind(src, dst),
];
// Summary for GET /api/polls/:id: how many costs (the tab shows once there is one).
export const costCount = async (env, id) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM expenses WHERE poll_id = ? AND kind = 'cost'").bind(id).first('n')) || 0;
