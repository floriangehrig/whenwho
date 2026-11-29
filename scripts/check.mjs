// npm run check: runs every static check and reports all failures at once (not just the first).
import { spawnSync } from 'node:child_process';

const CHECKS = [
  'check-user-data.mjs', // USER_DATA covers every table; privacy policy date
  'check-csp.mjs',       // inline script hashes in the CSP
  'check-i18n.mjs',      // German text for every t('…')
  'check-style.mjs',     // design-token ratchet, no inline handlers
];
const dir = new URL('.', import.meta.url).pathname;
let failed = 0;
for (const c of CHECKS) if (spawnSync(process.execPath, [dir + c], { stdio: 'inherit' }).status !== 0) failed++;
if (failed) { console.error(`${failed} of ${CHECKS.length} checks failed`); process.exit(1); }
