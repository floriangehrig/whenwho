// npm run check: every literal t('…') text in public/index.html has a German entry in germanText().
// Dynamic keys (t(x), t(`…${x}`)) can't be checked here. Missing entries fall back to English in the page,
// so this keeps German users from silently getting English.
import { readFileSync } from 'node:fs';

const root = new URL('..', import.meta.url).pathname;
const html = readFileSync(process.argv[2] || root + 'public/index.html', 'utf8'); // optional path: for testing the check
// Same as the English text on purpose, or not real UI text.
const SAME_IN_GERMAN = new Set(['English text', '…']);

// Source of `function germanText(){…}` by brace matching (strings and // comments skipped), then evaluated:
// it's the page's own object literal, in mixed quote styles, so evaluating beats parsing it by hand.
function fnSource(src, sig) {
  const s = src.indexOf(sig);
  if (s < 0) throw new Error(`${sig} not found in public/index.html`);
  let depth = 0, q = null;
  for (let i = src.indexOf('{', s); i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === '"' || c === "'" || c === '`') q = c;
    else if (c === '/' && src[i + 1] === '/') i = src.indexOf('\n', i);
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return src.slice(s, i + 1);
  }
  throw new Error(`${sig}: unbalanced braces`);
}
const de = new Function(`${fnSource(html, 'function germanText()')}; return germanText();`)();

const unescape = (s) => s.replace(/\\(u[0-9a-fA-F]{4}|.)/g, (m, c) =>
  c[0] === 'u' && c.length === 5 ? String.fromCharCode(parseInt(c.slice(1), 16)) : ({ n: '\n', t: '\t' }[c] ?? c));
const keys = new Map(); // text → first line
const lineAt = (i) => html.slice(0, i).split('\n').length;
for (const re of [/\bt\(\s*'((?:[^'\\\n]|\\.)*)'/g, /\bt\(\s*"((?:[^"\\\n]|\\.)*)"/g, /\bt\(\s*`((?:[^`\\$]|\\.)*)`/g])
  for (const m of html.matchAll(re)) { const k = unescape(m[1]); if (!keys.has(k)) keys.set(k, lineAt(m.index)); }

const missing = [...keys].filter(([k]) => !(k in de) && !SAME_IN_GERMAN.has(k));
if (missing.length) {
  for (const [k, line] of missing) console.error(`error: public/index.html:${line}: no German text for t(${JSON.stringify(k)}). Add it to germanText().`);
  process.exit(1);
}
console.log(`i18n ok: ${keys.size} texts have German entries`);
