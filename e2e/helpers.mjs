// Helpers for e2e tests. Accounts sign in through the real flow: request a code, read it from the mail catcher
// (e2e/serve.mjs), verify it.
import { expect } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { MAIL_PORT } from './serve-ports.mjs';

/** Signs `context` in as a new account named `name` via the emailed code. Returns { email }. */
export async function signIn(context, baseURL, name = 'Owner', email = `${randomBytes(5).toString('hex')}@example.com`) {
  // Each sign-in comes from its own made-up address, so the suite stays under the per-IP sign-in email limit (CODE_SENDS_IP).
  const headers = { origin: baseURL, 'cf-connecting-ip': `10.0.${randomBytes(1)[0]}.${randomBytes(1)[0]}` };
  const sent = await context.request.post('/api/auth/code', { headers, data: { email } });
  if (!sent.ok()) throw new Error(`code: ${sent.status()} ${await sent.text()}`);
  const mail = await (await fetch(`http://localhost:${MAIL_PORT}/last?to=${encodeURIComponent(email)}`)).json();
  const code = String(mail.text || mail.html || '').match(/\b(\d{3}\s?\d{3})\b/)[1].replace(/\s/g, '');
  const ok = await context.request.post('/api/auth/verify', { headers, data: { email, code } });
  if (!ok.ok()) throw new Error(`verify: ${ok.status()} ${await ok.text()}`);
  if (name) await context.request.patch('/api/me', { headers, data: { name } });
  return { email };
}

/** Marks the first-visit tours, the guest pitch and onboarding guides as seen (as the page does), so they don't cover the page. */
export const quiet = (context) => context.addInitScript(() => {
  try {
    const at = new Date().toISOString();
    localStorage.setItem('tour', JSON.stringify({ home: 1, new: 1, account: 1, answer: 1, edit: 1, manage: 1 }));
    localStorage.setItem('nudge', JSON.stringify({ at, onb: { home: at, push: at } }));
    localStorage.setItem('pitch', '"off"');
  } catch { /* storage blocked */ }
});

/** Collects uncaught page errors, console errors and HTTP 5xx responses. Call before navigating. */
export function watchErrors(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/^Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('response', (r) => { if (r.status() >= 500) errors.push(`HTTP ${r.status()}: ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return errors;
}

// Opens a poll tab like a person would: its button in the bar, or on phones through More when it's folded in there (docs/features/poll-tabs.md).
export async function openTab(page, key) {
  await page.locator('.atabs').waitFor();
  const bar = page.locator(`.atabs > [data-atab="${key}"]`);
  if (await bar.isVisible()) return bar.click();
  await page.locator('.atabs .amore > summary').click();
  await page.locator(`.atabs [data-amenu="${key}"]`).click();
}

// New poll form: switch an optional tab on in the Tabs section (Costs and Docs start off).
export async function formTabOn(page, key) {
  const sec = page.locator('[data-nset="tabs"]');
  if (!(await sec.evaluate((d) => d.open))) await sec.locator('> summary').click();
  const box = page.locator(`#n_tab_${key}`);
  if (!(await box.isChecked())) await sec.locator(`.sw:has(#n_tab_${key})`).click();
  await expect(box).toBeChecked();
}
