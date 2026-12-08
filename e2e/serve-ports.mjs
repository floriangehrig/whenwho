// Ports shared by e2e/serve.mjs, playwright.config.mjs and the tests (importing serve.mjs would start the server).
// Each Playwright worker gets its own server, database and mail catcher (so workers never wait on one another),
// and each `npm run e2e` picks fresh free ports (so runs from several sessions in one checkout don't collide).
// Worker i uses BASE + 2i (site) and BASE + 2i + 1 (mail). The runner picks BASE and puts it in the environment;
// the servers and workers it starts inherit it. E2E_PORT sets BASE by hand, E2E_WORKERS the number of workers.
import { createServer } from 'node:net';

export const WORKERS = +process.env.E2E_WORKERS || 4;

const isFree = (port) => new Promise((ok) => {
  const s = createServer().once('error', () => ok(false)).listen(port, () => s.close(() => ok(true)));
});
async function freeRange(n) {
  for (;;) {
    const base = 20000 + 2 * Math.floor(Math.random() * 15000);
    let all = true;
    for (let p = base; p < base + n && all; p++) all = await isFree(p);
    if (all) return base;
  }
}

if (!process.env.E2E_PORT) process.env.E2E_PORT = String(await freeRange(2 * WORKERS));
const BASE = +process.env.E2E_PORT;

/** Site port of each worker's server (the runner starts one per worker). */
export const SITE_PORTS = Array.from({ length: WORKERS }, (_, i) => BASE + 2 * i);
/** This process's server: a test worker's own one; in serve.mjs, the one it was started for (E2E_PORT). */
export const PORT = BASE + 2 * (+process.env.TEST_PARALLEL_INDEX || 0), MAIL_PORT = PORT + 1;
