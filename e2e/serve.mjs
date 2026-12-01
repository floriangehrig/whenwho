// Starts everything the e2e tests need, in order: a fresh local database, a mail catcher that stands in for
// Resend, then `wrangler dev` (local only: no remote bindings, no Cloudflare login).
// Mail catcher: GET http://localhost:<MAIL_PORT>/last?to=<address> → the newest email sent to that address.
import { execFileSync, spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { MAIL_PORT, PORT } from './serve-ports.mjs';

const STATE = '.wrangler/e2e-state';

rmSync(STATE, { recursive: true, force: true });
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'whenwho', '--local', '--persist-to', STATE], { stdio: 'ignore', env: { ...process.env, CI: '1' } });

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
const stop = () => { dev.kill('SIGTERM'); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);
dev.on('exit', (code) => process.exit(code ?? 0));
