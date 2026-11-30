// Meeting invitation emails: the meeting's open questions as a call to action, and the app card (Home Screen + account for
// guests, Home Screen + notifications for accounts without them). docs/features/meetings.md
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { meetingQuestions, questionCta } from '../src/meeting-mail.js';
import { ORIGIN, allDays, answerAs, answerAsGuest, api, day, makePoll, signIn } from './helpers.js';

const mt = { id: 'm1' };
const q = (id, link, extra = {}) => ({ id, type: 'short', label: id, link, ...extra });

describe('meetingQuestions', () => {
  it('picks the open questions linked to the meeting or asked before each meeting', () => {
    const qs = [
      q('linked', { to: 'meetings', ids: ['m1'] }),
      q('other', { to: 'meetings', ids: ['m2'] }),
      q('closed', { to: 'meetings', ids: ['m1'] }, { closed: true }),
      q('poll', { to: 'poll' }),
      q('beforeAll', { to: 'after', when: 'before' }),
      q('beforeOther', { to: 'after', when: 'before', ids: ['m2'] }),
      q('after', { to: 'after' }),
    ];
    expect(meetingQuestions(qs, mt).map((x) => x.id)).toEqual(['linked', 'beforeAll']);
  });
});

describe('questionCta', () => {
  it('lists up to 5 questions with a button to the Meetings tab', () => {
    const items = Array.from({ length: 7 }, (_, i) => ({ label: `Q${i}:`, req: i === 0 }));
    const c = questionCta('en', items, 'https://x/?p=1&tab=meetings');
    expect(c.label).toBe('7 questions about this meeting');
    expect(c.body).toContain('• Q0 (required)');
    expect(c.body).toContain('… and 2 more');
    expect(c.body).not.toContain('Q5');
    expect(c.button).toEqual({ href: 'https://x/?p=1&tab=meetings', label: 'Answer the questions' });
    expect(questionCta('en', [], 'x')).toBeNull();
    expect(questionCta('de', [{ label: 'Was bringst du mit?' }], 'x').button.label).toBe('Fragen beantworten');
  });
});

// Sends through the real route with email switched on; Resend calls are caught by a fetch spy.
async function send(path, as, body, vars = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { origin: ORIGIN, 'x-lang': 'en', cookie: as.cookie, 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }),
    { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com', VAPID_PUBLIC_KEY: 'x', VAPID_PRIVATE_KEY: 'x', ...vars }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
function catchMail() {
  const mails = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).includes('/emails')) { mails.push(JSON.parse(init.body)); return new Response(JSON.stringify({ id: 'x' })); }
    throw new Error('unexpected fetch ' + url);
  });
  return mails;
}
afterEach(() => vi.restoreAllMocks());

async function setup() {
  const owner = await signIn(undefined, 'Owner');
  const p = await makePoll(owner);
  const member = await signIn(undefined, 'Member');
  await answerAs(member, p, allDays(p), { email: member.email });
  await answerAsGuest(p, 'Gina', allDays(p), { email: 'gina@example.com' });
  const base = `/api/polls/${p.id}/instances/${p.instance.id}`;
  expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ date: day(2), start: 18, end: 20 }] } })).status).toBe(200);
  const m = (await api(`/api/polls/${p.id}`, { as: owner })).data.instance.meetings[0];
  expect((await api(base, { method: 'PATCH', as: owner, body: { questions: [
    { type: 'short', label: 'What will you bring?', req: true, link: { to: 'meetings', ids: [m.id] } },
    { type: 'short', label: 'Unrelated question', link: { to: 'poll' } },
  ] } })).status).toBe(200);
  return { owner, p, member, m, base };
}

describe('meeting invite emails', () => {
  const rcpt = (mail) => (mail.bcc || []).concat(mail.to), find = (mails, e) => mails.find((x) => rcpt(x).includes(e));
  const pushOnFor = (u) => env.DB.prepare("INSERT INTO push_subs (id, user_id, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, 'x', 'x', '')").bind('s' + u.id, u.id, 'https://push.example/' + u.id).run();
  const checkCards = (mails, { member, pushed }) => {
    const acc = find(mails, member.email), guest = find(mails, 'gina@example.com'), done = find(mails, pushed.email);
    expect(new Set([acc, guest, done]).size).toBe(3);
    for (const mail of [acc, guest, done]) {
      expect(mail.text).toContain('What will you bring? (required)');
      expect(mail.html).toContain('Answer the questions');
      expect(mail.html).not.toContain('<!--pitch');
    }
    for (const m of [acc, guest]) {
      expect(m.html).toContain('href="http://localhost/?guide=home"');
      expect(m.text).toContain('iPhone / iPad: in Safari');
      // Below the main button, above the small print; in the text above the footer.
      expect(m.html.indexOf('?guide=home')).toBeGreaterThan(m.html.lastIndexOf('>Answer the questions</a>'));
      expect(m.text.indexOf('?guide=home')).toBeLessThan(m.text.lastIndexOf('\n\n—\n'));
    }
    expect(guest.html).toContain('href="http://localhost/?account&amp;signup"');
    expect(guest.text).toContain('6-digit code');
    expect(guest.html).not.toContain('guide=push');
    expect(acc.html).toContain('href="http://localhost/?guide=push"');
    expect(acc.html).not.toContain('&amp;signup');
    expect(done.html + done.text).not.toContain('guide=');
    expect(done.html + done.text).not.toContain('Get more out of');
  };
  async function setupAll() {
    const x = await setup();
    const pushed = await signIn(undefined, 'Pia');
    await answerAs(pushed, x.p, allDays(x.p), { email: pushed.email });
    await pushOnFor(pushed);
    return { ...x, pushed };
  }

  it('asks for the meeting questions and gives each person the card they need', async () => {
    const x = await setupAll(), mails = catchMail();
    const r = await send(`${x.base}/meetings/${x.m.id}/send`, x.owner);
    expect(r.status).toBe(200);
    expect(r.data.sent).toBe(3);
    expect(mails.every((m) => !m.text.includes('Unrelated question') && m.attachments.length === 1)).toBe(true);
    checkCards(mails, x);
    // Counted once against the daily limit.
    const used = await env.DB.prepare('SELECT SUM(n) AS n, COUNT(*) AS c FROM mail_log WHERE user_id = ?').bind(x.owner.id).first();
    expect(used).toEqual({ n: 3, c: 1 });
  });

  it('does the same in "Email all meetings"', async () => {
    const x = await setupAll();
    const people = await api(`/api/polls/${x.p.id}/participants`, { as: x.owner });
    const ids = (people.data.participants || people.data).filter((y) => ['Member', 'Gina', 'Pia'].includes(y.name)).map((y) => y.id);
    const mails = catchMail();
    const r = await send(`/api/polls/${x.p.id}/meetings/send`, x.owner, { ids });
    expect(r.data.sent).toBe(3);
    checkCards(mails, x);
  });

  it('never puts two recipients in sight of each other', async () => {
    const x = await setupAll(), mails = catchMail();
    await send(`${x.base}/meetings/${x.m.id}/send`, x.owner);
    for (const m of mails) expect(m.to.length).toBe(1);
    const guests = [x.member.email, 'gina@example.com', x.pushed.email];
    for (const m of mails) if (guests.includes(m.to[0])) expect(m.bcc || []).toEqual([]);
    for (const e of guests) expect(mails.filter((m) => rcpt(m).includes(e)).length).toBe(1);
  });

  it('sends an organiser who is also a recipient one email with their own card', async () => {
    const x = await setupAll();
    await answerAs(x.owner, x.p, allDays(x.p), { email: x.owner.email });
    const mails = catchMail();
    expect((await send(`${x.base}/meetings/${x.m.id}/send`, x.owner)).data.sent).toBe(4);
    const mine = mails.filter((m) => rcpt(m).includes(x.owner.email));
    expect(mine.length).toBe(1);
    expect(mine[0].html).toContain('guide=push');
  });

  it('offers accounts nothing on a site without push', async () => {
    const x = await setupAll(), mails = catchMail();
    await send(`${x.base}/meetings/${x.m.id}/send`, x.owner, {}, { VAPID_PRIVATE_KEY: '' });
    expect(find(mails, x.member.email).html).not.toContain('guide=');
    expect(find(mails, 'gina@example.com').html).toContain('guide=home');
  });
});

describe('poll link in a meeting (inc.noLink)', () => {
  it('is in the calendar file by default and left out when turned off, without loading answers', async () => {
    const { owner, p, m, base } = await setup();
    const ics = async () => (await api(`/api/polls/${p.id}/calendar.ics?m=${m.id}`, { as: owner })).data.replace(/\r\n /g, '');
    expect(await ics()).toMatch(/🔗 Poll: /);
    expect((await api(base, { method: 'PATCH', as: owner, body: { meetings: [{ ...m, inc: { noLink: true, junk: 1 } }] } })).status).toBe(200);
    const saved = (await api(`/api/polls/${p.id}`, { as: owner })).data.instance.meetings[0];
    expect(saved.inc).toEqual({ noLink: true });
    expect(saved.answersText).toBeUndefined();
    expect(await ics()).not.toMatch(/🔗 Poll: /);
  });
});
