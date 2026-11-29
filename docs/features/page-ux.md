# Page-only UX

Guided tour and demos, To do strip, swipe to close, undo / redo.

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
