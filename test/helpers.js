// Shared helpers for Worker tests.
import { env } from 'cloudflare:test';
import { exports } from 'cloudflare:workers';

export const ORIGIN = 'http://localhost';

const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

/** Creates an account with a live session, the way verifyLoginCode does. Returns { id, email, cookie }. */
export async function signIn(email = `u${rid()}@example.com`, name = '') {
  const id = rid(), token = rid() + rid(), t = new Date().toISOString();
  const expires = new Date(Date.now() + 86400000).toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO users (id, email, name, created_at) VALUES (?, ?, ?, ?)').bind(id, email.toLowerCase(), name, t),
    env.DB.prepare('INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)')
      .bind(await sha256('session:' + token), id, expires, t),
  ]);
  return { id, email: email.toLowerCase(), cookie: `ww_session=${token}` };
}

/**
 * Calls the Worker like the page does. `as` = a signIn() result (or null for a guest).
 * Returns { status, data, headers }.
 */
export async function api(path, { method = 'GET', body, as = null, headers = {} } = {}) {
  const h = { origin: ORIGIN, 'x-lang': 'en', ...headers };
  if (body !== undefined) h['content-type'] = 'application/json';
  if (as) h.cookie = as.cookie;
  const res = await exports.default.fetch(new Request(ORIGIN + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }));
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, data, headers: res.headers };
}

/**
 * Replaces the stored one-time code for `key` (an email, `delete:<user id>`, `change:<user id>:<address>`)
 * with `code`, the way the Worker hashes it, so tests can finish code flows without reading email.
 */
export async function setCode(key, code = '123456') {
  await env.DB.prepare('UPDATE login_codes SET code_hash = ? WHERE email = ?').bind(await sha256(`code:${key}:${code}`), key).run();
  return code;
}

/** Answers a round as a guest (no account). */
export const answerAsGuest = (poll, name, entries, extra = {}) =>
  api(`/api/polls/${poll.id}/instances/${poll.instance.id}/responses`, { method: 'POST', body: { name, entries, ...extra } });

/** Answers a round as a signed-in account. */
export const answerAs = (user, poll, entries, extra = {}) =>
  api(`/api/polls/${poll.id}/instances/${poll.instance.id}/responses`, { method: 'POST', as: user, body: { entries, ...extra } });

/** Marks every date of the round with `v` ('y' | 'm' | 'n'). */
export const allDays = (poll, v = 'y') => Object.fromEntries(poll.dates.map((d) => [d, v]));

/** ISO date `n` days from today. */
export const day = (n = 0) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

/** Creates a one-off poll owned by `owner` over the next few days. Returns the GET /api/polls/:id data plus `id`. */
export async function makePoll(owner, extra = {}) {
  const r = await api('/api/polls', { method: 'POST', as: owner, body: { title: 'Team lunch', kind: 'single', startDate: day(1), endDate: day(5), ...extra } });
  if (r.status !== 201) throw new Error(`makePoll: ${r.status} ${JSON.stringify(r.data)}`);
  const g = await api(`/api/polls/${r.data.id}`, { as: owner });
  return { id: r.data.id, ...g.data };
}
