// Change it: follow-up prompts on AI results send the current state as `draft` (docs/features/ai.md).
// Workers AI is stubbed: the test checks what reaches the model and that drafts are checked.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api, makePoll, signIn } from './helpers.js';

let seen, answer, realAI;
beforeEach(() => {
  seen = []; realAI = env.AI;
  env.AI = { run: async (_model, input) => { seen.push(input.messages); return { response: answer }; } };
});
afterEach(() => { env.AI = realAI; });
const lastUser = () => seen.at(-1).at(-1).content;

describe('AI Change it', () => {
  it('sends the New poll form as it is now and checks the answer like a first one', async () => {
    answer = { title: 'Board games', icon: '🎲', description: '', kind: 'series', unit: 'month', every: 1, start_date: '', days: 0,
      answer_mode: 'slots', weekdays: ['fri'], from: 18, to: 22, location: '', questionnaire_title: '',
      questions: [{ type: 'yesno', label: 'Will you bring snacks?', help: '', options: [], required: false, private: false, place: false, add: false,
        rating_max: 5, low: '', high: '', count_label: '', after: 'no' }] };
    const draft = { title: 'Spieleabend', kind: 'series', unit: 'month', every: 1, answerMode: 'slots', hourStart: 17, hourEnd: 22,
      dayPattern: { wd: [0, 1, 2, 3, 4] }, questions: [{ type: 'radio', label: 'Which game?', options: [{ label: 'Catan' }], add: true }] };
    const r = await api('/api/polls/generate-text', { method: 'POST', body: { text: 'only Fridays, ask about snacks', draft } });
    expect(r.status).toBe(200);
    const msg = lastUser();
    expect(msg).toContain('"title":"Spieleabend"');
    expect(msg).toContain('"weekdays":["mon","tue","wed","thu","fri"]');
    expect(msg).toContain('"label":"Which game?"');
    expect(msg).toContain('"options":["Catan"]');
    expect(msg).toContain('Request: only Fridays, ask about snacks');
    expect(r.data.data.dayPattern).toEqual({ wd: [4] });
    expect(r.data.data.questions.map((q) => q.label)).toEqual(['Will you bring snacks?']);
  });

  it('refuses a draft that is not an object or too large', async () => {
    answer = {};
    expect((await api('/api/polls/generate-text', { method: 'POST', body: { text: 'x', draft: [1] } })).status).toBe(400);
    expect((await api('/api/polls/generate-text', { method: 'POST', body: { text: 'x', draft: { title: 'a'.repeat(13000) } } })).status).toBe(413);
    expect(seen.length).toBe(0);
  });

  it('sends the drafted questions and the Quick Suggest settings as the draft', async () => {
    const owner = await signIn(), poll = await makePoll(owner);
    const base = `/api/polls/${poll.id}/instances/${poll.instance.id}`;
    answer = { title: '', icon: '', questions: [{ type: 'short', label: 'Any diet?', help: '', options: [], required: false, private: true, place: false, add: false,
      rating_max: 5, low: '', high: '', count_label: '', after: 'no' }] };
    const q = await api(`${base}/questions-text`, { method: 'POST', as: owner,
      body: { text: 'drop the rating, add diet', draft: { title: '', questions: [{ type: 'rating', label: 'How was it?', rating: { max: 5 } }] } } });
    expect(q.status).toBe(200);
    expect(lastUser()).toContain('"type":"rating","label":"How was it?"');
    expect(q.data.questions[0]).toMatchObject({ label: 'Any diet?', vis: 'owner' });

    answer = { count: 2, per: 'week', hours: 0, min_people: 0, gap_days: 0, count_if_needed: true, count_maybe: false, days: ['tue'], dates: [], from: 8, to: 24 };
    const s = await api(`${base}/suggest-text`, { method: 'POST', as: owner,
      body: { text: 'not on Mondays', people: 3, draft: { s: { n: 2, per: 'week' }, wd: [0, 1], dates: [] } } });
    expect(s.status).toBe(200);
    expect(lastUser()).toContain('"count":2,"per":"week"');
    expect(lastUser()).toContain('"days":["mon","tue"]');
    expect(s.data.wd).toEqual([1]);
  });
});
