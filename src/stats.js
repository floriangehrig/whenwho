// Usage stats: anonymous daily totals (table daily_stats) and GET /api/stats for the site's owner.
// See docs/features/stats.md. Worker helpers come in as `h` from worker.js (STATS_HELPERS), so this module imports only small helpers.
import { mainAddress } from './mail-alias.js';

export const MAIL_KINDS = ['code', 'invite', 'reminder', 'digest', 'other'];
const DAYS = [7, 30, 90];
const BACKFILLED = ['signup', 'poll', 'answer']; // from before counting started, see migration 0046

const today = () => new Date().toISOString().slice(0, 10);

/** Adds `{ metric: n }` to today's totals, in one statement. Counting never breaks what's being counted. */
export async function count(env, adds) {
  const rows = Object.entries(adds).filter(([, n]) => n > 0);
  if (!rows.length) return;
  try {
    const day = today();
    await env.DB.prepare(`INSERT INTO daily_stats (day, metric, n) VALUES ${rows.map(() => '(?, ?, ?)').join(', ')}
      ON CONFLICT (day, metric) DO UPDATE SET n = n + excluded.n`).bind(...rows.flatMap(([m, n]) => [day, m, n])).run();
  } catch (e) { console.error('stats', e); }
}

/**
 * One email (or batch message) went out or failed: counted per recipient, like Resend does. With `m.tally` (an object) the
 * numbers are collected there for one count() at the end, so a run of many emails costs one D1 write.
 */
export async function countMail(env, msgs, ok) {
  const adds = {};
  for (const m of msgs) {
    const key = ok ? 'mail.' + (MAIL_KINDS.includes(m.kind) ? m.kind : 'other') : 'mail_fail';
    const n = [].concat(m.to || []).length + (m.bcc || []).length, into = m.tally || adds;
    into[key] = (into[key] || 0) + n;
  }
  await count(env, adds);
}

const totals = async (env) => env.DB.prepare(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM polls) AS polls,
  (SELECT COUNT(*) FROM responses) AS answers`).first();

/** Once a day (cron): keeps the day's totals, so accounts and polls deleted later don't change the past. */
export async function snapshot(env) {
  const t = await totals(env), day = today();
  await env.DB.batch(Object.entries(t).map(([k, n]) => env.DB.prepare(
    'INSERT INTO daily_stats (day, metric, n) VALUES (?, ?, ?) ON CONFLICT (day, metric) DO UPDATE SET n = excluded.n').bind(day, 'total.' + k, n)));
}

/** The site's owner: signed in with the address in the secret STATS_EMAIL (accounts prove their address with a code). */
export const isStatsOwner = (env, user) => !!(user && env.STATS_EMAIL && mainAddress(user.email.toLowerCase()) === mainAddress(env.STATS_EMAIL.trim().toLowerCase()));

/** GET /api/stats?days=7|30|90. 404 for everyone but the owner, so the page doesn't show it exists. */
export async function statsRoute(request, env, url, h) {
  if (!isStatsOwner(env, h.userOf(request))) throw new h.HttpError(404, 'Not found');
  const n = DAYS.includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 30;
  const end = today(), days = Array.from({ length: n }, (_, i) => h.addDays(end, i - n + 1));
  const [rows, start, total] = await Promise.all([
    env.DB.prepare('SELECT day, metric, n FROM daily_stats WHERE day >= ?').bind(days[0]).all(),
    env.DB.prepare("SELECT MIN(day) AS d FROM daily_stats WHERE metric = 'counting'").first('d'),
    totals(env),
  ]);
  const at = new Map(rows.results.map((r) => [r.day + ' ' + r.metric, r.n]));
  // null = not counted yet that day (shown as a gap, not as 0).
  const series = (m) => days.map((d) => at.get(d + ' ' + m) ?? (!start || (d < start && !BACKFILLED.includes(m)) ? null : 0));
  const metrics = {};
  for (const m of ['signup', 'login', 'poll', 'answer', 'ai', 'mail_fail', ...MAIL_KINDS.map((k) => 'mail.' + k)]) metrics[m] = series(m);
  metrics.users = days.map((d) => (d === end ? total.users : at.get(d + ' total.users') ?? null));
  return h.json({ days, since: start, total, metrics });
}
