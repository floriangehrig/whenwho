// Meeting invitation emails: the meeting's open questions as a call to action, and the Home Screen / account pitch
// only for people without an account. docs/features/meetings.md
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { appPitch, meetingQuestions, questionCta } from '../src/meeting-mail.js';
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

describe('questionCta / appPitch', () => {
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
  it('explains Home Screen and sign-up with steps', () => {
    const p = appPitch('en', 'https://when.example');
    expect(p.body).toContain('Add to Home Screen');
    expect(p.body).toContain('https://when.example/?account');
    expect(appPitch('de', 'https://when.example').body).toContain('Zum Home-Bildschirm');
  });
});

// Sends through the real route with email switched on; Resend calls are caught by a fetch spy.
async function send(path, as, body) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(ORIGIN + path, { method: 'POST', headers: { origin: ORIGIN, 'x-lang': 'en', cookie: as.cookie, 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }),
    { ...env, RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' }, ctx);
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
  it('asks for the meeting questions and pitches the app only to guests', async () => {
    const { owner, p, member, m, base } = await setup();
    const mails = catchMail();
    const r = await send(`${base}/meetings/${m.id}/send`, owner);
    expect(r.status).toBe(200);
    expect(r.data.sent).toBe(2);
    const toOf = (mail) => (mail.bcc || []).concat(mail.to);
    const acc = mails.find((x) => toOf(x).includes(member.email)), guest = mails.find((x) => toOf(x).includes('gina@example.com'));
    expect(acc && guest && acc !== guest).toBe(true);
    for (const mail of [acc, guest]) {
      expect(mail.text).toContain('What will you bring? (required)');
      expect(mail.text).not.toContain('Unrelated question');
      expect(mail.html).toContain(`?p=${p.id}&amp;tab=meetings`);
      expect(mail.html).toContain('Answer the questions');
    }
    expect(guest.text).toContain('Add to Home Screen');
    expect(guest.text).toContain('/?account');
    expect(acc.text).not.toContain('Add to Home Screen');
    expect(acc.html).not.toContain('Keep when-who at hand');
  });

  it('does the same in "Email all meetings"', async () => {
    const { owner, p, member } = await setup();
    const people = await api(`/api/polls/${p.id}/participants`, { as: owner });
    const ids = (people.data.participants || people.data).filter((x) => ['Member', 'Gina'].includes(x.name)).map((x) => x.id);
    const mails = catchMail();
    const r = await send(`/api/polls/${p.id}/meetings/send`, owner, { ids });
    expect(r.status).toBe(200);
    const all = mails.map((x) => ({ ...x, rcpt: (x.bcc || []).concat(x.to) }));
    const acc = all.find((x) => x.rcpt.includes(member.email)), guest = all.find((x) => x.rcpt.includes('gina@example.com'));
    expect(acc.text).toContain('What will you bring?');
    expect(guest.html).toContain('Answer the questions');
    expect(guest.text).toContain('Add to Home Screen');
    expect(acc.text).not.toContain('Add to Home Screen');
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
