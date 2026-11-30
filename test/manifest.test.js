// GET /api/manifest?p=: the app manifest that starts at a poll (docs/features/page-ux.md).
import { describe, expect, it } from 'vitest';
import { api } from './helpers.js';

describe('GET /api/manifest', () => {
  it('starts at the poll and stays the same app', async () => {
    const r = await api('/api/manifest?p=abc_DEF-1');
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ id: '/', start_url: '/?p=abc_DEF-1&app=1', scope: '/', display: 'standalone', name: 'when-who' });
    expect(r.data.icons.length).toBeGreaterThan(0);
  });

  it('takes nothing but a plain poll id', async () => {
    for (const p of ['', 'a/b', '//evil.example', 'x&y=1', 'a'.repeat(41)])
      expect((await api('/api/manifest?p=' + encodeURIComponent(p))).status).toBe(400);
  });
});
