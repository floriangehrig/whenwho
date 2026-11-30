// The app card in emails (src/mail-pitch.js): its texts, and the compact card in poll invites, question reminders and to-do emails.
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { appPitch, withPitchText } from '../src/mail-pitch.js';
import { ORIGIN, allDays, answerAsGuest, api, makePoll, signIn } from './helpers.js';

const SITE = 'https://when.example';

describe('appPitch', () => {
  it('full: perks, how-to steps and buttons for guests', () => {
    const p = appPitch('en', SITE, 'guest', 'full');
    for (const x of ['Add to Home Screen', 'Add to Home screen', 'Add to Dock', '6-digit code', `${SITE}/?guide=home`, `${SITE}/?account&signup`]) expect(p.text).toContain(x);
    expect(p.html).toContain('Show me how');
    expect(p.html).toContain(`href="${SITE}/?account&amp;signup"`);
  });
  it('compact: no steps, same buttons', () => {
    const p = appPitch('en', SITE, 'guest', 'compact');
    expect(p.text).not.toContain('Safari');
    expect(p.text).toContain(`${SITE}/?guide=home`);
    expect(p.html.length).toBeLessThan(appPitch('en', SITE, 'guest', 'full').html.length);
  });
  it('German, accounts, and nobody else', () => {
    expect(appPitch('de', SITE, 'guest', 'full').text).toContain('Zum Home-Bildschirm');
    expect(appPitch('de', SITE, 'account', 'full').text).toContain(`${SITE}/?guide=push`);
    expect(appPitch('en', SITE, 'account', 'full').text).not.toContain('signup');
    expect(appPitch('en', SITE, 'none', 'full')).toBeNull();
    expect(appPitch('en', '', 'guest', 'full')).toBeNull();
  });
  it('goes above the last footer of a text email', () => {
    expect(withPitchText('a\n\n—\nb\n\n—\nfoot', { text: 'P' })).toBe('a\n\n—\nb\n\nP\n\n—\nfoot');
    expect(withPitchText('a', { text: 'P' })).toBe('a\n\nP');
    expect(withPitchText('a', null)).toBe('a');
  });
});

async function call(path, as, body, method = 'POST', lang = 'en') {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, { method, headers: { origin: ORIGIN, 'x-lang': lang, 'content-type': 'application/json', ...(as ? { cookie: as.cookie } : {}) }, body: JSON.stringify(body || {}) }),
    { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
function catchMail() {
  const mails = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (!String(url).includes('/emails')) throw new Error('unexpected fetch ' + url);
    const b = JSON.parse(init.body); mails.push(...[].concat(b));
    return new Response(JSON.stringify({ id: 'x' }));
  });
  return mails;
}
afterEach(() => vi.restoreAllMocks());
const to = (mails, e) => mails.find((m) => m.to.includes(e));
const compact = (m, p) => {
  expect(m.html).toContain(`${ORIGIN}/?guide=home`);
  expect(m.html).toContain('&amp;signup');
  expect(m.html).not.toContain('<!--pitch');
  expect(m.text).not.toContain('Safari');
  // The personal link still replaces the poll's plain one.
  expect(m.text).toMatch(new RegExp(`\\?p=${p.id}[^\\s]*#k=`));
};

describe('compact card', () => {
  it('is in poll invites, in the poll\'s language', async () => {
    const owner = await signIn(undefined, 'Olga'), p = await makePoll(owner);
    const mails = catchMail();
    const r = await call(`/api/polls/${p.id}/invite`, owner, { people: [{ name: 'Gina', email: 'gina@example.com' }] }, 'POST', 'de');
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    const m = to(mails, 'gina@example.com');
    compact(m, p);
    expect(m.html).toContain('Mehr aus when-who');
  });
  it('is in question reminders and assigned to-dos', async () => {
    const owner = await signIn(undefined, 'Olga'), p = await makePoll(owner);
    await answerAsGuest(p, 'Gina', allDays(p), { email: 'gina@example.com' });
    const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
    await api(base, { method: 'PATCH', as: owner, body: { questions: [{ type: 'short', label: 'Allergies?', req: true }, { type: 'signup', label: 'Who brings what?', options: [{ label: 'Cake' }] }] } });
    const mails = catchMail();
    expect((await call(`${base}/questions/remind`, owner)).status).toBe(200);
    compact(to(mails, 'gina@example.com'), p);
    // Remind for everything open, and a to-do given to them.
    mails.length = 0;
    await env.DB.prepare("DELETE FROM login_attempts WHERE kind = 'qremind'").run();
    expect((await call(`${base}/remind`, owner)).status).toBe(200);
    compact(to(mails, 'gina@example.com'), p);
    // Remind opens the tab of what's still open, with the personal link in the button too.
    expect(to(mails, 'gina@example.com').text).toMatch(/&tab=questions#k=/);
    expect(to(mails, 'gina@example.com').html).toMatch(/href="[^"]*&(amp;)?tab=questions#k=/);
    mails.length = 0;
    const q = (await api(`/api/polls/${p.id}`, { as: owner })).data.instance.questions.find((x) => x.type === 'signup');
    const list = (await api(`/api/polls/${p.id}/participants`, { as: owner })).data, pid = (list.participants || list).find((x) => x.name === 'Gina').id;
    expect((await call(`${base}/tasks`, owner, { qid: q.id, act: 'assign', oid: q.options[0].id, pid })).status).toBe(200);
    compact(to(mails, 'gina@example.com'), p);
  });
  it('is never in sign-in codes', async () => {
    const mails = catchMail();
    expect((await call('/api/auth/code', null, { email: 'new@example.com' })).status).toBe(200);
    expect(mails.length).toBe(1);
    expect(mails[0].html + mails[0].text).not.toMatch(/guide=|<!--pitch/);
  });
});
