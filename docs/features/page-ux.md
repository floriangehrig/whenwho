# Page-only UX

Guest pitch, guided tour and demos, To do strip, swipe to close, undo / redo, reload from the header.

- **Guest pitch** (every time an invite is opened or refreshed while signed out): a short animated intro in `dialog#pitchdlg.dlg.pitch` (`pitchOpen`, `pitchGo`,
  `pitchHtml`, classes `pt-*`). Pages (`PITCH.n`, 6, or 4 in the installed app, one fewer when signed in): **this poll** (`ownerName` "invited you", tile, title, description, chips for dates /
  reply-by / people / answer mode, the first 7 days popping in) · **how it works** (an example week: `pitchDemo` taps days with a fake finger, bars
  rise, Thursday lights up; loops) · **questions and to-dos** (`pitchQHtml`: up to 3 of this round's questions with Required, the first two to-do
  items of `signup` questions, else marked examples; a "Your part" strip whose steps tick off in `pitchTodo`, loops) · **Home Screen
  call-to-action** (`.pt-cta`, `pitchCta`, redrawn each time it shows: `hsArt()` = icon drops onto a phone, badge, notification; `hsTitle()`, Show me
  how, Install now when `HS.bip`) · **how to add it** (`.pt-home`: the device guide drawn into `.pt-hs` via `HS.host` + `HS.embed`, with its device
  picker; starts on `pitchOs()` = this device, or iPhone on a computer that can't install; a picked device is kept in `PITCH.os`). Both show
  unless the site runs as the installed app (`pitchHome()` = `!pushStandalone()`) ·
  **create your account** (`pitchAccHtml`: perks and a sign-up form in the page,
  `form.codef#pt_signup` + `.verifyf` side by side, run by the page-wide sign-in submit handler; a correct code reloads the poll signed in;
  "I have an account" closes it and opens the app-bar sign-in). Skip, Esc, the backdrop, a swipe down or Go to the poll land on the poll;
  swipe left / right or ← → change pages (not while typing). `pitchAuto()` runs from `render()` before `tourAuto()` and opens it **once per page load** (`PITCH.tried`; back / forward cache too):
  signed out, not a draft, not in `myPolls`, also for guests who answered (page 1 then drops "Say when you're free"). Deep links (`?todo=`, `?chat`)
  skip it for that load (`PITCH.deep`). **Saved from a poll, the icon opens that poll**: the inline head script points `link[rel=manifest]` at
  `GET /api/manifest?p=` (`pollManifest`: the static manifest with `start_url` `/?p=<poll>&app=1` and `id` `/`; no keys, no poll data); boot puts the
  plain manifest back for signed-in people. Running as the installed app, boot takes `app=1` off the address: guests get the intro on its **create
  your account** page (`pitchResume()`, sessionStorage `fromIcon` = the poll, so a refresh does the same; another invite starts at page 1),
  signed-in people go to the home page. Guest keys don't travel (an iPhone app has its own storage). Nothing else is remembered; localStorage `pitch` = `"off"` keeps it away (tests). Closing it starts the guest tour (first time only) without its Welcome step
  (`PITCH.after`, step `welcome:1`); I have an account skips the tour for this page load. ? menu → What is when-who? (`data-pitch`, `pitchShow()`) shows it
  again on any open poll, signed in too (then without the create your account page; it only opens by itself for signed-out guests, `pitchCan()`). The Worker adds `ownerName` (the owner's account name) to `GET /api/polls/:id` for signed-out callers only.
  Reduced motion: no animations, demos show their end state. Tests: `e2e/pitch.spec.mjs` (`quiet()` sets `pitch` to `"off"` so other specs skip it).
- **Guided tour** (page only): spotlight walkthrough (`tourStart` / `tourShow` / `tourSteps(key)`, classes `tour-*`). Tours by page and role:
  `home`, `new`, `account`, and on a poll `answer` (people answering, viewers) ‹ `edit` (+ planner, questions editor, dates) ‹ `manage`
  (+ share, People, roles for the owner, Settings). Steps are `{ sel, title, body, go, when }`: `go()` opens the tab first, steps whose
  element isn't visible are skipped (so no AI / chat / closed round just shortens it). Shown once per tour (localStorage `tour`, a higher
  level marks the lower ones seen), started by `tourAuto()` after the page is drawn; replay with the ? button in the app bar (`tourButton`)
  or Take the tour in the account menu. When you add a main feature, add a step for it.
  A step may also have `art` (drawn above the text) and `act` (a button below it). For guests the poll tour has an Add to Home Screen step
  (`hsArt()`, Show me how opens the device guide on top; the tour ignores keys while `#hsdlg` is open) right before Create an account, which
  points at Sign up, or at Sign in on phones (Sign up is hidden there). Both are in the full tour only (? button), not the short auto-started one.
  Demo steps (`demo`, people who can answer): a fake finger (`tourPtr`, `demoKit`) paints days (`demoDays`), shows tap vs range
  (`demoRange`) and fine-tunes hours (`demoHours`) on My answer; `tourDemoSnap` / `tourDemoRestore` put the answer, mode, brush and
  undo history back when the demo steps end, nothing is saved.
  More demos drive the real panels (`demoKit`: `tap` clicks local controls, `poke` only shows a tap, `type`, `spot` widens the highlight):
  Quick fill, Fill with AI, Plan meetings (draws a draft, points at Schedule), Quick Suggest, Suggest with AI, Generate questions with AI,
  and on the New poll page Describe it / Create poll. AI demos never call the Worker: they play an example through the same apply code
  (`aiApply`, `sugAiApply`, `qAiShow`, `NEWDEMO.fill`). Each step's `go()` saves what it may change with `tourKeep(key, snap)`;
  `tourDemoRestore` puts it all back on every step change, ↻ and when the tour ends. The answer brush always starts in tap mode (range isn't remembered).
  Example-data demos: Busy times (`demoBusy`: example calendar events in `BUSY` with `ok: false` so `busySync` never PUTs, an example
  calendar in `CALS`, an example sharer in `P.data.busy`), See the others (`demoOthers`, two example answers when nobody else answered),
  Results (opens the best day), Add people (`pdlg` shown non-modal, `.tour-nm`, so the tour stays on top; Add not pressed) and Chat (types, never sends).
- **To do** (page only; organisers get only the questions meant for them, `qForMe` via `mine` from `GET .../form`): `todoList()` works out what's still open for me in this round from page state
  (availability not sent, required questions empty `qReqOpen`, vote groups without my vote, after-meeting questions via `qPromptPick(true)`).
  `todoSync()` draws the `#todo` strip under the header chips ("Your part": progress bar + steps from `todoSteps`, done ones struck through, voting locked until the availability is sent) (amber when the deadline is today / tomorrow) and the `.tdot` dots on the tabs;
  it runs from `renderBody`, `renderMeetings`, `renderQuestions` and `renderHeader`. Tapping a chip (`data-todo`) opens the tab and flashes the spot.
- **Swipe to close** (page only, phones): bottom sheets with a grab bar (`dialog.dlg`, the day panel `.dpanel`, the chat drawer) close with a downward
  swipe (`SHEETS` / `SW`, touch listeners; from the header always, from the body only when scrolled to the top; short drags snap back, `.sheet-drag`).
- **Undo / redo** (page only): two histories in `HIST`, `ans` (My answer: marks + Quick fill layers) and `plan` (planner drafts + Suggest dates).
  `histTick()` runs at the start of every `renderBody()` and pushes the last snapshot when the state changed, so any edit path is covered
  without hooks (one drag = one step; name/comment typing isn't tracked). ↶ / ↷ in one small grey box (`histSeg`, `.hseg`; My answer adds its ✕ Clear there) and ⌘Z / ⌘⇧Z / Ctrl+Y
  (not in text fields, dialogs or the chat). Reset when the round or the loaded answer changes (`histReset`). Max 50 steps.
- **Reload from the header** (page only): the poll's title and icon in the poll header are links to the poll (`.ph-re`, `data-preload`); a plain click
  reloads the page, ⌘ / Ctrl / Shift click opens the link as usual. Unsent marks come back after the reload (`unsentKeep`); unsent question answers,
  an answer being sent or an unsaved note ask first (own `confirm`, then `RELOAD_OK` skips the `beforeunload` question). Tests: `e2e/header-reload.spec.mjs`.
- **Motion** (rules and helpers: [design](../design.md)): the marker of poll tabs, home tabs and segmented controls glides to the new choice, the pane slides in
  by direction, and month / week pagers slide. Meeting rows, question rows, questionnaires, sections, groups, editors and the chat's search and reply bars slide
  down when they open and up when they close. Dialogs slide up (phones) or grow in, and leave the same way; menus pop out of their button; the day
  panel slides away when closed. Feedback: a marked day pops, Send's check draws, confetti for a first answer, a new poll and scheduled meetings,
  Results and vote bars grow, a ticked to-do's check draws, home tab numbers pop when they change, new chat messages rise in, the theme icon turns.
  Only on a click (or new data arriving), never with reduced motion. Tests: `e2e/motion.spec.mjs`.
