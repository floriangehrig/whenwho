// Built-in presets carry Docs notes and to-do lists (docs/features/presets.md).
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { quiet, signIn, watchErrors } from './helpers.mjs';

// Source of `sig {…}` by brace matching (strings and // comments skipped), as in scripts/check-i18n.mjs.
function fnSource(src, sig) {
  const s = src.indexOf(sig);
  let depth = 0, q = null;
  for (let i = src.indexOf('{', s); i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i);
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return src.slice(s, i + 1);
  }
}

test('built-in presets are valid and create their notes and to-dos', async ({ browser, baseURL }) => {
  const ctx = await browser.newContext();
  await signIn(ctx, baseURL, 'Olga');
  await quiet(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto('/?new');
  await expect(page.locator('#prsBtn')).toBeVisible();

  // Every built-in preset passes the Worker's preset checks, in English and in German. builtinPresets() lives inside the page's
  // script, so its source (with QB) is taken from the HTML and run here with t() = the English or German text.
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const de = new Function(`${fnSource(html, 'function germanText()')}; return germanText();`)();
  const src = html.slice(html.indexOf('const QB={'), html.indexOf('\n', html.indexOf('  ]; }', html.indexOf('function builtinPresets()'))));
  for (const lang of ['en', 'de']) {
    const tr = (k, v = {}) => (lang === 'de' && de[k] || k).replace(/\{(\w+)\}/g, (m, x) => v[x] ?? m);
    const presets = new Function('t', `${src}; return builtinPresets();`)(tr);
    expect(presets.filter((p) => (p.data.notes || []).length).length).toBeGreaterThan(15);
    expect(presets.filter((p) => (p.data.questions || []).some((q) => q.type === 'signup')).length).toBeGreaterThan(10);
    const bad = await page.evaluate(async (list) => {
      const out = [];
      for (const p of list) {
        const r = await fetch('/api/me/presets', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'chk ' + p.id, data: p.data }) });
        if (!r.ok) out.push(`${p.id}: ${r.status} ${await r.text()}`);
      }
      return out;
    }, presets);
    expect(bad).toEqual([]);
  }

  // Weekend trip: preview lists the notes, the summary carries them, and the poll gets them.
  await page.locator('#prsBtn').click();
  await page.locator('#ps_q').fill('Weekend trip');
  await page.locator('[data-psrow="b_trip"]').click();
  await expect(page.locator('[data-psrow="b_trip"] .ps-ns')).toContainText('Trip plan');
  await page.locator('[data-psuse="b_trip"]:not([data-psnoq])').click();
  await expect(page.locator('#sumQs')).toContainText('1 note');
  await page.locator('#createBtn').click();
  await expect(page).toHaveURL(/[?&]p=[A-Za-z0-9]+/);
  const pollId = new URL(page.url()).searchParams.get('p');
  await page.goto(`/?p=${pollId}`);
  await expect(page.locator('#dtabn')).toHaveText('1');
  await page.getByRole('navigation', { name: 'Manage this poll' }).getByRole('button', { name: 'Docs' }).click();
  await expect(page.locator('#docs')).toContainText('Trip plan');
  const g = await page.evaluate(async (id) => (await (await fetch('/api/polls/' + id)).json()).instance.questions, pollId);
  expect(g.find((q) => q.type === 'signup')).toMatchObject({ label: 'Tasks', options: expect.arrayContaining([expect.objectContaining({ label: 'Book the accommodation', slots: 1 })]) });
  // The packing list is a to-do list now (Everyone items), not a Docs note.
  expect(g.find((q) => q.label === 'Packing list')).toMatchObject({ type: 'signup', options: expect.arrayContaining([expect.objectContaining({ label: 'Rain jacket', each: true })]) });

  expect(errors, errors.join('\n')).toEqual([]);
});
