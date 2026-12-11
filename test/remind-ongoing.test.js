// Remind in ongoing polls (src/remind-ongoing.js): "Add new times" / "Check older times", people picked per reason,
// push or email, personal greeting. docs/features/ongoing-polls.md → Remind
import { createExecutionContext, env, waitOnExecutionContext } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/worker.js';
import { ongoingRemindMail, ongoingRemindText, reasonsFor } from '../src/remind-ongoing.js';
import { ORIGIN, answerAs, answerAsGuest, api, day, makePoll, signIn } from './helpers.js';

const VARS = { RESEND_API_KEY: 'test', MAIL_FROM: 'polls@example.com' };
async function call(p, as, method, body, vars = {}, lang = 'en') {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`${ORIGIN}/api/polls/${p.id}/remind-ongoing`, { method, body: body ? JSON.stringify(body) : undefined,
    headers: { origin: ORIGIN, 'x-lang': lang, 'content-type': 'application/json', ...(as ? { cookie: as.cookie } : {}) } }), { ...env, ...VARS, ...vars }, ctx);
  await waitOnExecutionContext(ctx);
  return { status: res.status, data: await res.json() };
}
function catchMail() {
  const mails = [];
  mails.push_ = [];
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (String(url).includes('/emails')) { mails.push(...[].concat(JSON.parse(init.body))); return new Response(JSON.stringify({ id: 'x' })); }
    mails.push_.push(String(url)); return new Response('', { status: 201 }); // push services
  });
  return mails;
}
afterEach(() => vi.restoreAllMocks());
const b64u = (u8) => btoa(String.fromCharCode(...u8)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
// Real keys, so the push really gets encrypted and signed (the push service itself is stubbed).
async function vapidKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  return { VAPID_PUBLIC_KEY: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))), VAPID_PRIVATE_KEY: (await crypto.subtle.exportKey('jwk', kp.privateKey)).d };
}
async function subKeys() {
  const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  return { p256dh: b64u(new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey))), auth: b64u(crypto.getRandomValues(new Uint8Array(16))) };
}
const ago = (h) => new Date(Date.now() - h * 3600000).toISOString();
const span = (a, b) => Object.fromEntries(Array.from({ length: b - a + 1 }, (_, i) => [day(a + i), 'y']));

// Olga runs "Game night". Anna (guest, email) entered up to day 10, two days ago; Ben (account) up to day 56, two days ago;
// Carl (guest, email) up to day 56, just now.
async function game() {
  const olga = await signIn(undefined, 'Olga'), ben = await signIn(undefined, 'Ben Baker');
  const r = await api('/api/polls', { method: 'POST', as: olga, body: { title: 'Game night', kind: 'ongoing', answerMode: 'days' } });
  const p = { id: r.data.id, ...(await api(`/api/polls/${r.data.id}`, { as: olga })).data };
  const anna = await answerAsGuest(p, 'Anna Lee', span(0, 10), { email: 'anna@example.com' });
  const b = await answerAs(ben, p, span(0, 56));
  await answerAsGuest(p, 'Carl', span(0, 56), { email: 'carl@example.com' });
  await env.DB.prepare('UPDATE responses SET updated_at = ? WHERE id IN (?, ?)').bind(ago(48), anna.data.id, b.data.id).run();
  return { olga, ben, p };
}

describe('who gets reminded', () => {
  it('"new times" when someone’s times end a week or more before the round; "older times" when saved over a day ago', () => {
    const inst = { end_date: day(56) }, t = day(0), now = Date.now();
    expect(reasonsFor(null, inst, t, now)).toEqual({ fresh: t, check: false });
    expect(reasonsFor({ entries: JSON.stringify(span(0, 10)), updated_at: ago(48) }, inst, t, now)).toEqual({ fresh: day(11), check: true });
    expect(reasonsFor({ entries: JSON.stringify(span(0, 52)), updated_at: ago(2) }, inst, t, now)).toEqual({ fresh: null, check: false });
    expect(reasonsFor({ entries: JSON.stringify({ [day(-5)]: 'y' }), updated_at: ago(48) }, inst, t, now)).toEqual({ fresh: t, check: false }); // only past days
    expect(reasonsFor({ entries: JSON.stringify({ [day(3) + 'T19']: 'y' }), updated_at: ago(48) }, inst, t, now).fresh).toBe(day(4)); // hour keys
  });
  it('lists the people per reason with how they can be reached', async () => {
    const { olga, p } = await game();
    const r = await call(p, olga, 'GET');
    expect(r.status).toBe(200);
    expect(r.data.fresh.map((x) => [x.name, x.from])).toEqual([['Anna Lee', day(11)]]);
    expect(r.data.check.map((x) => x.name).sort()).toEqual(['Anna Lee', 'Ben Baker']);
    expect(r.data.check.find((x) => x.name === 'Anna Lee')).toMatchObject({ mail: true, push: false });
  });
  it('is for organisers of ongoing polls only', async () => {
    const { ben, p } = await game();
    expect((await call(p, ben, 'GET')).status).toBe(403);
    const o = await signIn(), one = await makePoll(o);
    expect((await call(one, o, 'GET')).status).toBe(400);
  });
});

describe('sending', () => {
  it('emails each picked person with their first name, asks "Still all right?" and waits 10 minutes', async () => {
    const { olga, p } = await game();
    const mails = catchMail();
    const pv = (await call(p, olga, 'GET')).data, ben = pv.check.find((x) => x.name === 'Ben Baker');
    const r = await call(p, olga, 'POST', { kinds: ['fresh', 'check'], pick: { fresh: pv.fresh.map((x) => x.id), check: [ben.id] }, via: 'mail', message: 'January is busy!' }, {}, 'de');
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ emailed: 2, pushed: 0 });
    const a = mails.find((m) => m.to.includes('anna@example.com')), b = mails.find((m) => m.text.includes('Hallo Ben,'));
    expect(a.subject).toBe('Olga fragt: Wann hast du Zeit?');
    expect(a.text).toContain('Hallo Anna,');
    expect(a.text).toContain('Für die Zeit ab ');
    expect(a.text).not.toContain('vor einer Weile'); // Anna wasn't picked for "older times"
    expect(a.text).toContain('„January is busy!“');
    expect(b.subject).toBe('Passen deine Zeiten noch?');
    expect(b.text).toContain('Hallo Ben,');
    expect(mails.some((m) => m.text.includes('Hallo,'))).toBe(true); // the organiser's copy
    expect(mails.every((m) => !m.text.includes('\u0001') && !m.html.includes('\u0001'))).toBe(true);
    expect((await env.DB.prepare('SELECT recheck_at FROM polls WHERE id = ?').bind(p.id).first('recheck_at'))).toBeTruthy();
    const again = await call(p, olga, 'POST', { kinds: ['fresh'], via: 'mail' });
    expect(again.status).toBe(429);
  });
  it('pushes to accounts that get push (auto), emails the rest, and shows it in the bell', async () => {
    const { olga, ben, p } = await game();
    const vapid = await vapidKeys(), dev = await subKeys();
    await env.DB.prepare("INSERT INTO push_subs (id, user_id, endpoint, p256dh, auth, lang, created_at) VALUES (?, ?, 'https://fcm.googleapis.com/x', ?, ?, 'en', ?)")
      .bind('s' + Date.now(), ben.id, dev.p256dh, dev.auth, new Date().toISOString()).run();
    const sent = catchMail();
    const pv = (await call(p, olga, 'GET', null, vapid)).data;
    expect(pv.check.find((x) => x.name === 'Ben Baker').push).toBe(true);
    const r = await call(p, olga, 'POST', { kinds: ['fresh', 'check'], via: 'auto' }, vapid);
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ pushed: 1, emailed: 1 });
    expect(sent.push_).toEqual(['https://fcm.googleapis.com/x']);
    const ev = await env.DB.prepare("SELECT * FROM poll_events WHERE poll_id = ? AND kind = 'ongoing_remind'").bind(p.id).first();
    expect(ev.tagged).toBe(ben.id);
    expect(JSON.parse(ev.ref).k).toEqual(['check']);
    const bell = (await api('/api/me/bell', { as: ben })).data.items.find((x) => x.kind === 'ongoing_remind');
    expect(bell.text).toBe('Do your times still work? Olga is checking in. If so, one tap is enough.');
  });
  it('"Push" leaves out people without push; nothing picked is an error', async () => {
    const { olga, p } = await game();
    catchMail();
    const r = await call(p, olga, 'POST', { kinds: ['fresh'], via: 'push' });
    expect(r.data).toMatchObject({ pushed: 0, emailed: 0, missing: ['Anna Lee'] });
    expect((await call(p, olga, 'POST', { kinds: ['check'], pick: { check: [] } })).status).toBe(400);
  });
});

describe('texts', () => {
  it('push lines in both languages', () => {
    expect(ongoingRemindText('Ben', { k: ['fresh'], f: '2027-01-05' }, 'de')).toBe('Ben plant die nächsten Treffen. Wann hast du ab 5. Jan. Zeit?');
    expect(ongoingRemindText('Ben', { k: ['fresh', 'check'] }, 'en')).toBe('Ben is planning the next meetups. Add new times and check your old ones still work.');
    expect(ongoingRemindText('', { k: ['check'] }, 'de')).toBe('Passen deine Zeiten noch? Die Organisation fragt kurz nach. Wenn ja, reicht ein Tipp.');
  });
  it('the email has one button and the check line only when it applies', () => {
    const h = { mailBlocks: (x) => JSON.stringify(x) };
    const both = ongoingRemindMail({ lang: 'en', title: 'Game night' }, 'Ben', { kinds: ['fresh', 'check'], from: '2027-01-05', link: 'L' }, h);
    expect(both.subject).toBe('Ben asks: when are you free?');
    expect(both.text).toContain('Your times from 5 January are still missing.');
    expect(both.text).toContain('And you entered some of your times a while ago.');
    const check = ongoingRemindMail({ lang: 'de', title: 'Spieleabend' }, 'Ben', { kinds: ['check'], link: 'L' }, h);
    expect(check.text).toContain('ein paar deiner Zeiten für „Spieleabend“ hast du vor einer Weile eingetragen.');
    expect(check.html).toContain('Zeiten ansehen');
  });
});
