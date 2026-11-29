// npm run check: design-token ratchet for public/index.html (see docs/design.md).
// - Inline event handlers (onclick="…") are never allowed (CSP).
// - Raw hex colours outside the :root token blocks and inline style="…" attributes may not grow: their counts are
//   capped by scripts/style-baseline.json. Removing some lowers the cap with `node scripts/check-style.mjs --update`.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const file = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'public/index.html', baseFile = root + 'scripts/style-baseline.json';
const html = readFileSync(file.startsWith('/') ? file : root + file, 'utf8');

// Blank out every CSS block whose selector starts with :root (the tokens, one nesting level), keeping line numbers.
const withoutTokenBlocks = (src) =>
  src.replace(/(:root[^{]*\{)([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (m, open, body) => open + body.replace(/[^\n]/g, ' ') + '}');
const scan = withoutTokenBlocks(html);

const HEX = /(?<![&\w])#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})(?![\w-])/g;
const STYLE = /\bstyle="/g;
const HANDLER = /\son[a-z]+=["']/g;
const count = (re, s) => (s.match(re) || []).length;
const now = { hexColours: count(HEX, scan), inlineStyles: count(STYLE, html) };

const errors = [];
const handlers = [...html.matchAll(HANDLER)].map((m) => html.slice(0, m.index).split('\n').length);
if (handlers.length) errors.push(`${file}: inline event handlers on line(s) ${handlers.join(', ')}. Use addEventListener (CSP).`);

let base = {};
try { base = JSON.parse(readFileSync(baseFile, 'utf8')); } catch { /* first run */ }
if (process.argv.includes('--update')) {
  writeFileSync(baseFile, JSON.stringify(now, null, 2) + '\n');
  console.log(`style baseline set: ${JSON.stringify(now)}`);
  process.exit(errors.length ? 1 : 0);
}

// Lines added since the last commit that contain the pattern: most likely the new ones.
function addedLines(re) {
  try {
    const diff = execFileSync('git', ['diff', 'HEAD', '-U0', '--', file], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    let n = 0; const out = [];
    for (const l of diff.split('\n')) {
      const h = l.match(/^@@ -\d+(?:,\d+)? \+(\d+)/); if (h) { n = +h[1]; continue; }
      if (l.startsWith('+') && !l.startsWith('+++')) { if (new RegExp(re.source).test(l)) out.push(`  ${file}:${n}: ${l.slice(1).trim().slice(0, 120)}`); n++; }
    }
    return out;
  } catch { return []; }
}
const LABEL = { hexColours: ['raw hex colours', HEX, 'use a token from :root (add one, light + dark, if missing)'],
  inlineStyles: ['inline style="…" attributes', STYLE, 'use a class with token values'] };
for (const k of Object.keys(now)) {
  if (base[k] == null) continue;
  const [label, re, hint] = LABEL[k];
  if (now[k] > base[k]) errors.push(`${file}: ${now[k] - base[k]} new ${label} (${now[k]} > ${base[k]}): ${hint}. See docs/design.md.\n${addedLines(re).join('\n')}`);
  else if (now[k] < base[k]) console.log(`note: ${label} went down to ${now[k]} (cap ${base[k]}). Lock it in: node scripts/check-style.mjs --update`);
}
if (errors.length) { for (const e of errors) console.error('error: ' + e); process.exit(1); }
console.log(`style ok: ${now.hexColours} raw hex colours, ${now.inlineStyles} inline styles, no inline handlers`);
