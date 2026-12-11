# when-who

Availability polls ("when is everyone free?") with recurring poll series, meeting scheduling,
.ics calendar export, sign-in by emailed code and optional emails (Resend). Runs on Cloudflare Workers + D1. No framework and no build step.

## Layout
- `src/worker.js`: the API (`/api/*`), the hourly cron job (`scheduled`) and email sending. Plain JS module.
- `public/index.html`: the whole web app (HTML + CSS + vanilla JS in one file), served via the `ASSETS` binding.
- `migrations/`: D1 schema migrations, numbered `NNNN_description.sql`.
- `wrangler.toml`: Worker name `whenwho`, D1 binding `DB` (database `whenwho`), cron trigger, optional email config.

## Feature docs (read the ones your task touches, not all)
Each file in `docs/features/` describes one feature: tables, endpoints, function names, page state and localStorage keys.
Before changing a feature, read its doc. After changing it, update the doc in the same commit. A new main feature gets a new file plus a line here.
- [data-model](docs/features/data-model.md): `polls`, `instances`, `participants`, `users`, `responses`, sessions, mail log
- [accounts-and-roles](docs/features/accounts-and-roles.md): sign-in by code, email change, roles / caps (`see` ‹ `edit` ‹ `manage` ‹ `own`), tabs, invited-only
- [calendars-and-busy](docs/features/calendars-and-busy.md): linked calendars (iCal / OAuth), shared busy hours, busy from other polls
- [home-tabs](docs/features/home-tabs.md): home page tabs Inbox · Polls · Calendar, spotlight, Chats card, app icon badge (`/api/me/badge`)
- [overview](docs/features/overview.md): home page (Your polls, filters), Next up, calendar, To do card, chat line on cards
- [poll-groups](docs/features/poll-groups.md): `poll_folders`, live .ics feeds (all polls + per group; full / busy-only; include options, `src/feeds.js`)
- [people-and-contacts](docs/features/people-and-contacts.md): friends, one email = one person, merging, Contacts, contact groups
- [personal-links](docs/features/personal-links.md): per-guest links (`LINK_KEY`), per-guest emails
- [chat](docs/features/chat.md): poll chat, threads, reactions, tags, guest read access, drawer
- [notifications](docs/features/notifications.md): Web Push, notify prefs / events / digests, device guides, onboarding, nudge, subscribe bar, notification bell (`src/bell.js`)
- [questions](docs/features/questions.md): questions / questionnaires, AI generate, Remind, after-meeting, in meetings, every round, placeholders
- [todos](docs/features/todos.md): to-do lists (question type `signup`, `src/tasks.js`): take items, add your own, assign, slots, done ticks, grouped by who, templates, batch edit, lists for every meeting + Bring tab + what-to-bring push (`src/bring.js`)
- [meetings](docs/features/meetings.md): answers in a meeting, place search, Quick Suggest, Suggest with AI
- [ai](docs/features/ai.md): Fill with AI, Generate a poll, Help assistant (`HELP_DOC`)
- [presets](docs/features/presets.md): poll presets, built-ins, question presets
- [notes](docs/features/notes.md): Docs tab: Markdown notes per poll (`src/notes.js`), file uploads to R2 (built, off)
- [costs](docs/features/costs.md): Costs tab: who paid what, splits, balances, fewest settle-up payments (`expenses`, `src/costs.js`)
- [stats](docs/features/stats.md): usage stats (`?stats`, owner only via `STATS_EMAIL`, `src/stats.js`): daily totals, email kinds
- [data-rights](docs/features/data-rights.md): export, account deletion (`USER_DATA`), retention
- [guest-mode](docs/features/guest-mode.md): using the app without an account, claiming guest answers on sign-up, guest data delete / export
- [page-ux](docs/features/page-ux.md): guest pitch on invites, guided tour + demos, To do strip, swipe to close, undo / redo
- [ongoing-polls](docs/features/ongoing-polls.md): kind `ongoing` (no end, rolling calendar, reminder rules, "Still all right?", earlier versions, convert a series, Remind now with people + push / email, `src/ongoing.js`, `src/remind-ongoing.js`)
- [poll-tabs](docs/features/poll-tabs.md): poll tab bar (More on phones, Settings gear), switching tabs off (`polls.tabs_off`), yellow "new" dots
- Also: [design](docs/design.md) (UI conventions), [constitution](docs/constitution.md) (non-negotiables) and [testing](docs/testing.md) (how to write tests),
  [brainstorming](docs/brainstorming.md) (feature ideas, not planned; read only when picking what to build next).

## Way of working
General practices (check before done, feature specs, two-option proposals, no push) come from the `ai-practices` plugin
(`~/workspace/claude-plugins/plugins/ai-practices`); this project's settings for it are in `.claude/practices.json`.

## Commands
- `npm install` once.
- `npm run db:migrate:local` then `npm run dev`: local site at http://localhost:8787 with a local database.
- `npm test`: Worker tests (Vitest in the real Workers runtime, local D1, ~2 s). Runs before every turn ends via the Stop hook.
- `npm run e2e`: browser tests (Playwright with the installed Brave, own local server + mail catcher, ~30 s).
- `npm run db:migrate:remote`: apply new migrations to the production database.
- Deploys happen automatically when `main` is pushed to GitHub (Cloudflare Workers Builds).
  Other branches get a preview URL. `npx wrangler deploy` deploys by hand.

## Rules
- **Schema changes:** follow the `add-migration` skill (`.claude/skills/add-migration`). In short: add a new migration file
  (`npx wrangler d1 migrations create whenwho <name>`). Never edit or delete an applied migration.
  **Personal data stays covered:** with every new migration, add its tables to `USER_DATA` (export + delete, or `skip` with a reason),
  check new columns are exported / deleted with their table, then set `USER_DATA_REVIEWED` to the migration's number. If it stores a new kind
  of personal data, describe it in the privacy policy (`renderPrivacy`) and bump `PRIVACY_UPDATED`. `npm run check` fails until this is done:
  run it before committing.
  Apply it to production (`npm run db:migrate:remote`) **before** pushing code that depends on it, and keep changes backwards compatible
  (add columns with defaults, don't rename or drop in the same release).
- **Legal pages** (required in Germany): `?imprint` (Impressum, § 5 DDG), `?privacy` and `?rules` (DSA: content rules, how to report illegal content),
  linked in `siteFoot()` on every page and in the email footer. Their data comes from `OPERATOR_NAME` / `OPERATOR_ADDRESS` / `OPERATOR_PHONE` /
  `CONTACT_EMAIL` / `DPA_NAME` in `wrangler.toml` (via `/api/config`). When a feature sends data somewhere new or stores something new, update the
  privacy policy (`renderPrivacy`, bump `PRIVACY_UPDATED`): that includes any new outside service (a `fetch` to a new host, a new CSP entry,
  a new email or AI use). Load nothing from third parties on page load (the Inter font is self-hosted in `public/fonts/`).
- Production config (custom domain, `MAIL_FROM`, `SITE_URL`, `TURNSTILE_SITE_KEY`) is in `wrangler.toml`; `RESEND_API_KEY` and `TURNSTILE_SECRET` are secrets.
  Usage stats page (optional): secret `STATS_EMAIL` = the owner's account email.
  Personal invite links (optional): secret `LINK_KEY` (any long random string; changing it kills all personal links).
  Calendar sign-in (optional): secrets `CAL_TOKEN_KEY` plus `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` and/or `MS_CLIENT_ID`/`MS_CLIENT_SECRET`;
  redirect URI `<site>/api/oauth/{google|microsoft}/callback`. Without them the Connect buttons are hidden and only iCal links work.
  Email is sent through the Resend HTTP API (`sendEmail` in the Worker). Without `RESEND_API_KEY`, sign-in codes are printed to the `npm run dev` log.
- Cost guard: the site is meant to run on the Workers Free plan (hard limits, no usage billing) + Resend free tier.
- Secrets (API tokens, email settings) never go in the repo. Use `wrangler secret put` or the dashboard, and `.dev.vars` locally (git-ignored).
- **CSP:** the page's two inline `<script>` blocks are allowed by sha256 hash (no `'unsafe-inline'`), so after editing either one run
  `node scripts/check-csp.mjs --fix` (updates `CSP` in the Worker and `public/_headers`; `npm run check` fails until then). No inline
  `on…=` handlers in HTML or templates: use `addEventListener`. Poll passwords are throttled per IP and per poll (`guardedPasswordOk`);
  `RL_WRITE` / `RL_PLACES` (Rate Limiting bindings in `wrangler.toml`) cap changes and place lookups per IP per minute.
- Keep the app dependency-free: one HTML file, inline CSS/JS. Escape all user content with `esc()` in the page and validate all input in the Worker.
- **Languages (English + German):** every user-visible string in the page goes through `t('English text',{vars})`, with its German text
  added to `germanText()` at the end of the script (missing entries fall back to English; `npm run check` fails on a literal `t('…')`
  without one, via `scripts/check-i18n.mjs`). Dates use `LOC`. The language picker (System default / English / Deutsch) is in the app bar
  (saved as `lang` in localStorage; default = browser language). Server error messages stay English and are translated in `api()` via `tErr()`.
  The page sends `x-lang`; the Worker stores it as `polls.lang` when the owner creates, edits or invites, and writes that poll's emails in it.
- Secrets in requests: respondent edit key in `x-edit-key`, poll password in `x-poll-password` (`?pw=` for calendar and image URLs).
  `x-admin-key` is only accepted by `POST /api/polls/:id/claim` (moving an old admin-link poll into an account).
- Before committing: `npm test` passes (the Stop hook runs it), and for page changes `npm run e2e` too. New behaviour gets a test
  (see [testing](docs/testing.md)); a fixed bug gets a test that failed before the fix.
- Commit messages: short imperative summary ("Add reminder emails"), with a body if it isn't obvious.
