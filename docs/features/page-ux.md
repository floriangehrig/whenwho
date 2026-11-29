# Page-only UX

Guest pitch, guided tour and demos, To do strip, swipe to close, undo / redo.

- **Guest pitch** (first visit to an invite while signed out): a short animated intro in `dialog#pitchdlg.dlg.pitch` (`pitchOpen`, `pitchGo`,
  `pitchHtml`, classes `pt-*`). Pages (`PITCH.n`, 4 or 5): **this poll** (`ownerName` "invited you", tile, title, description, chips for dates /
  reply-by / people / answer mode, the first 7 days popping in) · **how it works** (an example week: `pitchDemo` taps days with a fake finger, bars
  rise, Thursday lights up; loops) · **questions and to-dos** (`pitchQHtml`: up to 3 of this round's questions with Required, the first two to-do
  items of `signup` questions, else marked examples; a "Your part" strip whose steps tick off in `pitchTodo`, loops) · **Add to Home Screen /
  Install** (only when `pitchHome()` = `hsCan()||hsDeskInstall()`: the device guide drawn into `.pt-hs` via `HS.host` + `HS.embed`, this
  device's steps only, no picker; Install now when `HS.bip`) · **create your account** (`pitchAccHtml`: perks and a sign-up form in the page,
  `form.codef#pt_signup` + `.verifyf` side by side, run by the page-wide sign-in submit handler; a correct code reloads the poll signed in;
  "I have an account" closes it and opens the app-bar sign-in). Skip, Esc, the backdrop, a swipe down or Go to the poll land on the poll;
  swipe left / right or ← → change pages (not while typing). `pitchAuto()` runs from `render()` before `tourAuto()` and opens it only when
  signed out, not a draft, not already answered (`P.myResp`), not in `myPolls`, and no To do / chat deep link is pending. **Once per device**:
  localStorage `pitch`, set when it opens (cleared by Reset info popups). Closing it starts the guest tour without its Welcome step
  (`PITCH.after`, step `welcome:1`); I have an account skips the tour for this page load. ? menu → What is when-who? (`data-pitch`) shows it
  again for signed-out guests. The Worker adds `ownerName` (the owner's account name) to `GET /api/polls/:id` for signed-out callers only.
  Reduced motion: no animations, demos show their end state. Tests: `e2e/pitch.spec.mjs` (`quiet()` sets `pitch` so other specs skip it).
- **Guided tour** (page only): spotlight walkthrough (`tourStart` / `tourShow` / `tourSteps(key)`, classes `tour-*`). Tours by page and role:
  `home`, `new`, `account`, and on a poll `answer` (people answering, viewers) ‹ `edit` (+ planner, questions editor, dates) ‹ `manage`
  (+ share, People, roles for the owner, Settings). Steps are `{ sel, title, body, go, when }`: `go()` opens the tab first, steps whose
  element isn't visible are skipped (so no AI / chat / closed round just shortens it). Shown once per tour (localStorage `tour`, a higher
  level marks the lower ones seen), started by `tourAuto()` after the page is drawn; replay with the ? button in the app bar (`tourButton`)
  or Take the tour in the account menu. When you add a main feature, add a step for it.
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
