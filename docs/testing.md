# Testing

There are two kinds of tests. Both are dev-only and nothing from them ships.

| | Worker tests | Browser tests (e2e) |
|---|---|---|
| Run | `npm test` | `npm run e2e` |
| Tools | Vitest + `@cloudflare/vitest-plugin` (`vitest.config.mjs`) | Playwright (`playwright.config.mjs`) |
| What runs | `src/worker.js` inside the real Workers runtime, a fresh local D1 per test file, all migrations applied (`test/setup.js`) | The real page in the installed Brave, against `wrangler dev --local`: one server, database and mail catcher per Playwright worker (`e2e/serve.mjs`, `e2e/serve-ports.mjs`) |
| Speed | about 2 s; the Stop hook runs it before every turn ends | full suite about 5–7 min in 4 workers (was ~10 min serial); run only the specs you touch while working |
| Files | `test/*.test.js` | `e2e/*.spec.mjs` |

Neither kind ever reaches Cloudflare or sends real email. The Worker tests use `remoteBindings: false`, and the e2e server uses `--local`. Email goes to a mail catcher in `e2e/serve.mjs`.

## Worker test helpers (`test/helpers.js`)
- `signIn(email?, name?)`: an account with a live session, written straight to D1. Returns `{ id, email, cookie }`.
- `api(path, { method, body, as, headers })`: calls the Worker like the page does (same origin, `x-lang: en`, JSON). Returns `{ status, data, headers }`.
- `makePoll(owner, extra?)`: a one-off poll over the next 5 days. Returns the `GET /api/polls/:id` data plus `id`.
- `answerAsGuest(poll, name, entries)` / `answerAs(user, poll, entries)` / `allDays(poll, 'y')`.
- `setCode(key, code?)`: sets a known one-time code (`email`, `delete:<uid>`, `change:<uid>:<address>`), so code flows can finish without reading email.
- For direct database checks, `import { env } from 'cloudflare:test'` gives `env.DB`.

## E2E helpers (`e2e/helpers.mjs`)
- `signIn(context, baseURL, name)`: the real code-by-email sign-in; the code is read from the mail catcher.
- `quiet(context)`: marks the first-visit tours and onboarding guides as seen, so they don't cover the page.
- `watchErrors(page)`: collects page errors, console errors and HTTP 5xx responses. End each test with `expect(errors).toEqual([])`.
- Prefer roles and labels in selectors (`getByRole('tab', { name: 'Results' })`) over CSS classes. When text appears in several places, add `.filter({ visible: true })`.
- Never write to the e2e database from the test process while the server runs. Go through the API or the page instead (a second writer causes D1 internal errors).
- A different Chromium-based browser can be used with `E2E_BROWSER=/path/to/binary npm run e2e`.
- **Speed:** spec files run in 4 workers at once (`E2E_WORKERS=1` for a serial run; don't use `--workers`, the servers
  are started per worker). Each run picks free ports, so several sessions can run e2e in the same checkout at once.
  The migrated database is built once per set of migrations (`.wrangler/e2e-db-<hash>`) and copied for each server.
  While working, run only the specs your change touches (`npx playwright test notes costs`); the full suite before a push.
- Tests in one file share nothing with other files: each worker has its own database, but a worker runs many files one
  after another, so never count rows across the whole database or assume it is empty.

## What to test
- **New feature:** each acceptance criterion in its `docs/features/<feature>.md` becomes at least one test. Server rules (permissions, validation, privacy) go in Worker tests; user flows go in e2e tests.
- **Bug fix:** first a test that fails, then the fix.
- **Coverage so far:** sign-in by code, creating and answering polls, closed rounds, poll passwords, the cross-site guard, roles (`edit` / `manage` / `own`), invited-only polls, export and account deletion, and the create → answer → see flow in the browser (English and German).
