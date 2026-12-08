// Starts everything the e2e tests need, in order: a fresh local database, a mail catcher that stands in for
// Resend, then `wrangler dev` (local only: no remote bindings, no Cloudflare login).
// Mail catcher: GET http://localhost:<MAIL_PORT>/last?to=<address> → the newest email sent to that address.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { MAIL_PORT, PORT } from './serve-ports.mjs';

const STATE = `.wrangler/e2e-state-${PORT}`; // one per run, so parallel runs don't wipe each other's database

// Applying all migrations takes about a minute, so it happens once per set of migrations: the result is kept in
// .wrangler/e2e-db-<hash of migrations/> and copied for each server. The first server to start builds it (a lock
// directory keeps the others waiting); a changed or added migration gives a new hash and a fresh build.
const hash = createHash('sha256');
for (const f of readdirSync('migrations').sort()) hash.update(f).update(readFileSync(`migrations/${f}`));
const TEMPLATE = `.wrangler/e2e-db-${hash.digest('hex').slice(0, 12)}`, DONE = `${TEMPLATE}/.done`, LOCK = `${TEMPLATE}.lock`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
while (!existsSync(DONE)) {
  try { mkdirSync(LOCK, { recursive: false }); } catch { // another server is building it, or a killed run left its lock
    try { if (Date.now() - statSync(LOCK).mtimeMs > 180_000) rmSync(LOCK, { recursive: true, force: true }); } catch {}
    await sleep(500); continue;
  }
  try {
    if (!existsSync(DONE)) {
      rmSync(TEMPLATE, { recursive: true, force: true });
      execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'whenwho', '--local', '--persist-to', TEMPLATE], { stdio: 'ignore', env: { ...process.env, CI: '1' } });
      writeFileSync(DONE, '');
    }
  } finally { rmSync(LOCK, { recursive: true, force: true }); }
}
rmSync(STATE, { recursive: true, force: true });
cpSync(TEMPLATE, STATE, { recursive: true });

const mails = [];
createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const data = JSON.parse(body || '{}');
      for (const m of Array.isArray(data) ? data : [data]) mails.push(m);
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(Array.isArray(data) ? { data: data.map((_, i) => ({ id: 'm' + i })) } : { id: 'm' + mails.length }));
    });
    return;
  }
  if (url.pathname === '/last') {
    const to = (url.searchParams.get('to') || '').toLowerCase();
    const m = [...mails].reverse().find((x) => [].concat(x.to || [], x.bcc || []).some((a) => String(a).toLowerCase().includes(to)));
    res.statusCode = m ? 200 : 404;
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify(m || null));
  }
  res.statusCode = 404; res.end();
}).listen(MAIL_PORT);

const vars = { TURNSTILE_SECRET: '', RESEND_API_KEY: 'test', RESEND_API_URL: `http://localhost:${MAIL_PORT}`, SITE_URL: `http://localhost:${PORT}`, STATS_EMAIL: 'stats-owner@example.com' };
const dev = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--persist-to', STATE,
  ...Object.entries(vars).flatMap(([k, v]) => ['--var', `${k}:${v}`])], { stdio: 'inherit' });
const stop = () => { dev.kill('SIGTERM'); rmSync(STATE, { recursive: true, force: true }); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
dev.on('exit', (code) => process.exit(code ?? 0));
