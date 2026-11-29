# Proposal: an AI-assisted way of working for when-who

## Context

You feel the project isn't following best practices for AI-assisted engineering, and you want it to have a consistent design, modular and reliable code, and low token use. Here is what the repo looks like today (measured):

| Fact | Value | Why it matters for an agent |
|---|---|---|
| `public/index.html` | 14,412 lines, **1.5 MB (~380k tokens)** | Larger than any context window. Every task starts with grep-hunting, and the agent never sees a whole feature at once. Edits land beside code it has not read, which causes drift and duplicate helpers. |
| `src/worker.js` | 6,481 lines, 486 KB (~120k tokens) | The same problem on a smaller scale. |
| `CLAUDE.md` | 400 lines, **54 KB (~14k tokens)** | Loaded into *every* session and every subagent. It is mostly a feature encyclopaedia, so the few hard rules are buried. Instructions in CLAUDE.md are advisory: the longer it gets, the less of it the model reliably follows. |
| Automated tests | **none** | The only check is a manual "test it with `npm run dev`", plus 2 static checks (`check-user-data`, `check-csp`). The agent has nothing objective to iterate against, so you end up being the test suite. |
| Design tokens | 24 CSS custom properties vs **131 distinct hex colours** in the page | Each feature invents its own look, so design consistency depends on luck. |
| Cross-cutting obligations | i18n (`germanText`), `HELP_DOC`, tour step, `USER_DATA`, privacy text, CSP hash, migration order | These live as prose in CLAUDE.md. They are easy to forget, and nothing enforces most of them. |
| Pace | ~280 commits, mostly large features | High throughput, but each feature adds to the two monoliths. |

The core diagnosis: **the setup relies on the model remembering things instead of on the environment checking them.** The best practices that hold up all point the same way: make the codebase readable in small pieces, write knowledge down where it is loaded only when needed, and turn every "must" into a check that runs on its own.

## Guiding principles

1. **Verification beats instruction.** A failing test or check tells the agent more than a paragraph in CLAUDE.md. Anything that must happen every time goes into a hook or `npm run check`, not into prose.
2. **Context is the scarce resource.** Files an agent can read whole (target ≤ ~1,000–1,500 lines), a short always-loaded index, and detail loaded on demand.
3. **One source of truth per concern:** design tokens for the look, a spec per feature for behaviour, `USER_DATA` for personal data (you already do this well, so extend the pattern).
4. **Small loops.** Plan → spec → test → implement → check → review → commit, one feature per session.

## 1. Build a verification harness first (biggest lever)

- **Worker tests:** use Vitest + `@cloudflare/vitest-pool-workers`, which runs tests inside the real workerd runtime with a local D1. Start with the risky core: permissions (`roleOf` / `isAdmin` with caps), `createResponse` identity rules (guest, account, personal link), `USER_DATA` export and delete, validation (`validateQuestions`), the cron jobs (`deleteStalePolls`, `notifyDigests`), and email-change flows.
- **End-to-end tests:** Playwright scripts for the flow CLAUDE.md asks you to test by hand: create a poll, answer it in a second browser context, check the overview, and do it in German. These replace the manual step and give the agent a "done" signal.
- **Visual regression:** Playwright screenshots of ~10 key screens (overview, poll, People, chat drawer, dialogs) at phone and desktop width, light and dark. This is what catches design drift.
- **Extend `npm run check`** with cheap static lints in the same style as your existing scripts:
  - every `t('…')` has a German entry (flag missing keys);
  - no raw hex colours or new inline `style=` outside the token block;
  - no `on…=` attributes;
  - each migration number ≤ `USER_DATA_REVIEWED`;
  - `HELP_DOC` mentions each top-level feature flag.
- **Hooks** (`.claude/settings.json`, checked in):
  - `PostToolUse` on Edit/Write runs the fast lints;
  - `Stop` runs `npm run check` plus the unit tests, so a turn cannot end "done" on red;
  - optionally a `PreToolUse` guard that blocks `git push` (your memory already says pushing deploys to production).
- **Decision for you:** these are **dev-only dependencies**. The shipped app stays dependency-free and has no build step. I suggest you read the "dependency-free" rule as applying to the runtime only.

## 2. Make the code modular without adding a build step

- **Worker:** split it into native ES modules (`src/routes/polls.js`, `src/routes/me.js`, `src/chat.js`, `src/push.js`, `src/mail.js`, `src/ai.js`, `src/cron.js`, `src/lib/*`). Wrangler already bundles module imports, so you still have no build step of your own.
- **Page:** move to `<script type="module" src="/js/…">` files served as assets (`core.js`, `i18n.js`, `ui/*.js`, `features/chat.js`, `features/questions.js`, …) and `/css/tokens.css`, `/css/components.css`.
  - This also **simplifies CSP**: `script-src 'self'` replaces the sha256 hashes, so `check-csp --fix` largely goes away.
  - The German strings move to `i18n/de.js`, which is out of the way of feature work.
- **Strangler approach, not a big-bang rewrite:**
  - extract a module whenever you touch a feature;
  - start with the leaf areas (push, place search, help assistant, presets);
  - keep the tests green at every step.
- **Rough budget:** one or two dedicated refactor sessions for the Worker and a few for the page, interleaved with normal work. Tests from §1 must exist first, so you can tell the behaviour did not change.

## 3. Context architecture (token efficiency)

- **Trim `CLAUDE.md` to ~100 lines / ≤ 8 KB:**
  - what the app is;
  - the module map ("where things live");
  - commands;
  - the hard rules (migrations, privacy, i18n, CSP, no push);
  - pointers to the docs.

  This saves ~10k+ tokens per session and per subagent, and the rules stop being buried.
- **Move the feature encyclopaedia to `docs/features/<feature>.md`**, one file per feature (chat, notifications, questions, poll groups, calendar, …). The agent reads only what the task touches.
  - Optionally add path-scoped `CLAUDE.md` files in `src/` and `public/js/features/` that load automatically when the agent works there.
- **Project skills** (`.claude/skills/`) for the repeat workflows that are now prose:
  - `add-migration`: create the file, update `USER_DATA`, privacy text, `USER_DATA_REVIEWED`, migrate local and remote in the right order;
  - `new-feature`: a definition-of-done checklist covering i18n, help doc, tour step, privacy, tests, docs;
  - `ui-component`: use the tokens and components from §4.

  A skill costs tokens only when it is used.
- **Session habits:**
  - one feature per session, `/clear` between features;
  - use subagents for wide searches, so file dumps stay out of the main context;
  - plan mode for anything over ~1 hour;
  - a cheaper model for mechanical work (lints, renames, i18n backfill) and the strongest model for design work.

## 4. Consistent design

- **Design tokens as the only source:**
  - consolidate the 131 hex colours into a palette plus semantic tokens (`--surface`, `--text-muted`, `--accent`, `--danger`, …) in `tokens.css`, with spacing (you already have `--s3`), radius, shadows and type scale;
  - the lint in §1 blocks new raw values.
- **A small component library** inside the page: `card`, `chip`, `menu`, `sheet/dialog`, `seg`, `toggle`, `icon button + ⓘ tip`, each with one JS helper and one CSS block.
- **A living style guide:** a `?styleguide` route that renders every component in each state, light and dark. It serves as documentation for the agent ("use what is here") and as the target for the visual-regression screenshots.
- **`docs/design.md`**, about one page: icon-first UI, ⓘ tips instead of help text, gaps between stacked blocks, phone-first sheets, wording style. These come from your existing memories, made explicit and shared.

## 5. Spec engineering: is it relevant?

**Yes, in a light form. A heavy toolchain is not worth it here.**

- **What it is:** you write a short, structured spec (intent, behaviour, API, data, permissions, acceptance criteria) *before* the code. The agent then implements against it, and the spec stays as the source of truth.
- **Tools:**
  - GitHub Spec Kit and Kiro push you through constitution → spec → plan → tasks → implement;
  - Tessl goes further, toward "spec as source".
- **What independent reviews found** (e.g. Böckeler on martinfowler.com):
  - the structure helps;
  - the heavy pipelines are too much for small changes and create a lot of Markdown to review.

  For a solo developer shipping small features fast, they would slow you down.
- **Most of the spec already exists, just in the wrong form:** your CLAUDE.md feature sections *are* specs, but they are written after the fact, all in one file, and have no tests attached.
- **What I recommend: "spec-anchored" features.**
  - each feature gets `docs/features/<name>.md` with fixed headings: *Purpose · Behaviour · API · Data / migration · Permissions · Privacy · i18n / help / tour · Acceptance criteria*;
  - for a new feature, write the spec in plan mode first and agree on it;
  - each acceptance criterion becomes a test (§1), which is what keeps spec and code from drifting apart;
  - keep a `docs/constitution.md`, a few lines: no runtime deps, Free plan limits, GDPR, EN + DE. It holds the non-negotiables your CLAUDE.md rules already state.
- **When to use it:** if you later want more ceremony for big features, Spec Kit's templates can be adopted for those features only. Small fixes skip the spec.

## 6. The resulting daily loop

1. New session → plan mode → read the relevant `docs/features/*.md` → write or update the spec and its acceptance criteria.
2. Write the failing tests (Worker and/or Playwright).
3. Implement in the relevant module; the hooks run the lints on every edit.
4. `npm run check` + tests + e2e (the Stop hook) → `/code-review` → commit (you push).
5. Keep docs current as part of the definition of done (the `new-feature` skill checks it).

## Roadmap

| Phase | Work | Effort |
|---|---|---|
| 0 | Trim CLAUDE.md, move feature docs to `docs/features/`, add `docs/design.md` + constitution, add hooks for the existing checks | ½ day |
| 1 | Vitest workers pool + first ~30 Worker tests on permissions, identity and data rights; Playwright smoke e2e (create, answer, overview, DE) | 1–2 days |
| 2 | New lints (i18n keys, raw colours, inline style); project skills `add-migration` / `new-feature` | ½ day |
| 3 | Split the Worker into modules behind the tests | 1–2 days |
| 4 | Token consolidation + `?styleguide` + visual snapshots | 1–2 days |
| 5 | Split the page into ES modules feature by feature (strangler), switch CSP to `'self'` | ongoing, a few sessions |

## Verification of the proposal itself

Success is measurable:
- CLAUDE.md ≤ 8 KB;
- no file > ~1,500 lines;
- `npm test` + `npm run check` + e2e green in a `Stop` hook;
- 0 new raw colours (lint);
- fewer "Fix …" follow-up commits per feature;
- shorter sessions (watch `/cost` or the usage view before and after).

## After approval

I'll save this proposal as `docs/ai-workflow-proposal.md` in the repo (not committed until you say so), and then, if you want, start Phase 0.
