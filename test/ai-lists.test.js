// ✨ on the Lists tab: questions-text with kind 'lists' writes to-do / packing lists only (docs/features/todos.md).
// Workers AI is stubbed: the test checks the prompt and that only lists come back, with "everyone" items.
import { env } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api, makePoll, signIn } from './helpers.js';

let seen, answer, realAI;
beforeEach(() => {
  seen = []; realAI = env.AI;
  env.AI = { run: async (_model, input) => { seen.push(input.messages); return { response: answer }; } };
});
afterEach(() => { env.AI = realAI; });
const q = (type, label, options = [], everyone = []) => ({ type, label, help: '', options, everyone, required: false, private: false, place: false, add: false,
  rating_max: 5, low: '', high: '', count_label: '', after: 'no' });

describe('AI lists', () => {
  it('asks for lists, keeps only lists, and returns everyone-items apart', async () => {
    const owner = await signIn(), poll = await makePoll(owner);
    const base = `/api/polls/${poll.id}/instances/${poll.instance.id}`;
    answer = { title: 'Trip', icon: '🏕️', questions: [q('signup', 'Packing list', ['Tent', 'Stove', 'tent'], ['Sleeping bag', 'Headlamp']), q('rating', 'How was it?'), q('signup', 'Empty')] };
    const r = await api(`${base}/questions-text`, { method: 'POST', as: owner, body: { text: 'camping weekend', kind: 'lists' } });
    expect(r.status).toBe(200);
    expect(seen[0][0].content).toContain('to-do lists and packing lists');
    expect(r.data.group).toBe(null);
    expect(r.data.questions).toEqual([expect.objectContaining({ type: 'signup', label: 'Packing list', options: ['Tent', 'Stove'], everyone: ['Sleeping bag', 'Headlamp'], add: true })]);

    // Without kind it is the normal question generator: the rating stays.
    const n = await api(`${base}/questions-text`, { method: 'POST', as: owner, body: { text: 'camping weekend' } });
    expect(seen[1][0].content).not.toContain('to-do lists and packing lists');
    expect(n.data.questions.map((x) => x.type)).toEqual(['signup', 'rating', 'signup']);
  });

  it('says so when the model made no list', async () => {
    const owner = await signIn(), poll = await makePoll(owner);
    answer = { title: '', icon: '', questions: [q('short', 'Anything else?')] };
    const r = await api(`/api/polls/${poll.id}/instances/${poll.instance.id}/questions-text`, { method: 'POST', as: owner, body: { text: 'x', kind: 'lists' } });
    expect(r.status).toBe(502);
  });
});
