# To-dos (sign-up lists)

"Who brings which side to the barbecue?" A to-do list is a question of type `signup` in a round's Questions tab.
People take items themselves, anyone who may answer can add their own item, and organisers can assign items to people.
Internal names avoid the existing To do card / strip (`todo*`, `td*`): the type is `signup`, events and mail are `task_*`, and the endpoint is `/tasks`.

## Data (no migration)
- **Question** (`instances.questions`, `validateQuestions`): `{ type: 'signup', options: [{ id, label, slots?, section? }], add, …usual fields }`.
  - `slots` is 1–99. Empty means any number of people.
  - `section` (optional text, up to 60 characters) is the named section the item sits under ("Food", "Drinks"). Items of one section
    are listed together, in the order of their first item. People's own items have none.
  - `add` (people add their own items) is on unless the organiser turns it off.
  - `link`, `who`, `req`, `vis`, `closed` and `repeat` work as for other questions. `req` means "take at least one".
- **Answers** live in the claimant's own `form_answers.extra` row:
  - `a[qid] = [oid…]`: items they took (claimed or assigned)
  - `by[qid] = [oid…]`: the ones an organiser assigned
  - `done[qid] = [oid…]`: the ones they ticked done
  - `add[qid] = [{ id, label, slots? }]`: their own items. These go away with their answers, like suggested options.
- An item is **done** when everyone who took it has ticked it.
- `form_answers` is already in `USER_DATA`, so nothing new to export or delete.

## Worker (`src/tasks.js`, helpers passed in as `h` from `worker.js`)
`POST /api/polls/:id/instances/:iid/tasks` takes `{ qid, act, oid?, pid?, label?, slots?, name?, email?, fid?, rid? }` (`tasksRoute`). It returns
`{ ok, id, pid, name, extra, taken, editKey? }`, the same shape as `PUT …/form`.

| act | Who | Rules |
|---|---|---|
| `claim` / `drop` | the person | round open, question not closed, `canAnswer`; a full item gives 409; only an organiser may drop an assigned item (403) |
| `add` / `remove` | the person (their own items); organisers (any item) | same as claim; the adder takes the new item; duplicate labels give 409; up to `MAX_ADD_OPTIONS` per person; remove also clears everyone's claims of it |
| `done` / `undone` | the person, on items they took | also after the round closes |
| `assign` / `unassign` | cap `manage` | `pid` must be in the poll; writes (or creates) that person's row; slots apply |

- New guests on `claim` / `add` get a participant and an edit key like `saveForm` does (shared helper `formPerson`).
- `PUT …/form` never changes `signup` answers. `validateExtra` copies `a` / `by` / `done` / `add` for them from the old row.
- `GET /api/polls/:id` sends:
  - `form.taken = { qid: { oid: n } }` (counts only) to everyone, also with `hide_results` / `vis: 'owner'`, so slots show.
  - Rows carry `by` / `done` next to `extra` under the same visibility as the answers.
- **Events:**
  - `claim` / `add` fire `qanswer`.
  - `assign` fires `task_assigned` (type `questions`, `TAGGED_KINDS`, `tagged` = the assignee's account, ref `{ t: label }`).
  - A guest with an email and no account gets `taskMail` with their personal link (mail quota).
- **To do:** `pendingQuestions` skips `signup` unless `req`. `myTodo` adds the kind `tasks` (`n` = items I took and haven't ticked) for open
  rounds and rounds that ended in the last 14 days. That count is in `/api/me/badge` too. `todoWords` has `tasks`.

## Page (`public/index.html`)
Mockup: `docs/mockups/questions-and-todos.html`.
- `qBody` → `qTasks(q)`: one live view (also for organisers). Each item row (`.qopt.tk`, a grid) shows:
  - **I'll do it** / **Drop** as the box + text (`.qpick`; a lock instead of the tick on items the organiser gave me)
  - one status on the right (`.tk-st`): my **Done** toggle (`.tk-d`) on items I took, else "Done" when everyone ticked it, else the slots
    counter ("1 of 2 left" / "Full", `.tk-n`)
  - on the line under the text (`.tk-ps`): chips of the people who took it (✓ done, person-plus = assigned), my slots left, and for
    organisers a dashed **+** (`[data-tkpick]`, "Assign to…" when nobody has it) and × for items that can be removed

  The **+** opens the person picker (`tkPickOpen`, dialog `#tkpdlg`: a bottom sheet on phones, search from 7 people, multi-select up to
  the slots, `P.qparts`). Done assigns the newly ticked people and takes off the unticked ones (`tkSetPeople` → `assign` / `unassign`).
  "Add a to-do" (with a slots stepper) sits at the bottom.

  **Sections:** when any item has a `section`, the list shows a small **All · Still open · Mine** bar (`.tk-flt`, `P.tkf[qid]`, not saved)
  and each section under a foldable header (`.tk-sh`, `[data-tksec]`) with "2 of 4" (items anyone took). Items without a section
  (also people's own) go last under **Other**. Folded sections are saved per poll in localStorage `tkfold:<poll>` as `qid:section`.
  Still open = items that still need people (`tkNeeds`). A section with nothing left after the filter is hidden. Every tap calls `/tasks` right away (`qTaskAct`). A 409 shows a toast and redraws.
- **Editor:** "＋ Section" next to "＋ To-do" adds a section header row (`[data-qesec]`); the items under a header belong to it. While the
  editor is open the headers are rows in `P.qedit.options` (`{ sec: 1, label }`, `tkx` = expanded, `tkRowsOf`); Save turns them back
  into each item's `section` (`tkItemsOf`). Removing a header moves its items to the one above. The type **To-dos** has per item: text, People needed (slots) and, for organisers outside the New poll page, an assign
  slot (`[data-qeas]`, avatars of who has it) that opens the same picker. Picks wait in `P.qedit.asg = { oid: [pid] }` and are applied
  after the list is saved (`qeAsgSave`, also for new lists and new items). Plus the "People can add their own" switch. Items / options
  sit in one box of 48px rows; on phones the switches are a one-column list. Tile icon ✅ "To-dos". `qSummary` shows "3 of 6 taken".
- **Group by Person** on the Questions tab (`qByPerson`) shows the item's section next to the list's name in each row's sub-line.
- **Your part:** `todoList` / `todoSteps` key `tasks` ("To-dos · n") jumps to the first list with an open item. The home To do card handles the kind `tasks`.

- **Phones (≤ 560px):** the item's text takes the whole first line; my Done goes under it, then the people line (36px touch targets).
  In the editor, an item's slots / assign / × go on a second line under its text. The add row (`.qadd.tkadd`) puts People needed and ＋
  under the text field.

## Templates
Questions for every new meeting (`meet_questions`) and for every round (`round_questions`) can be To-dos lists (Settings → Questions, mqt engine).
`tplOpt` in the Worker keeps each item's `slots` and `section` in the templates and in every copy (`roundQuestionCopies`, `applyMeetDefaults`); `mqSig` counts
slots and sections only when set, so older signatures stay the same and unedited copies follow slot / section changes. The page keeps `section`
in presets (`qFromPreset`, `qDraftSet`), duplicates and the Settings → Questions editor (`mqtOpt`; sections are edited in the list's own
editor only). Tests: `test/template-todos.test.js`, `test/todo-sections.test.js`.

## Acceptance criteria
1. An owner saves a `signup` question with slots. Slots of 0 or 100 give 400.
2. A guest claims an item and is counted in `form.taken`. Another claim on a full 1-slot item gives 409.
3. A guest adds their own item and has taken it. Deleting their answers removes the item.
4. A `manage` organiser assigns an item to another person. A non-organiser `assign` gives 403. The assignee can't `drop` it (403) but can tick it `done`.
5. `PUT …/form` can't change `signup` answers, `by` or `done`.
6. `done` works after the round closes. `claim` doesn't (409).
7. `assign` logs `task_assigned` with `tagged` = the assignee's account. A guest with an email gets a mail.
8. `/api/me/todo` lists `tasks` until they're ticked done.
9. With `hide_results`, a guest still gets `form.taken` but no rows.
10. In the browser, an owner creates a To-dos list. A guest takes an item, sees "To-dos · 1" in Your part, and ticks it done. The owner assigns an item to the guest from the person picker.
11. A To-dos template with slots in Settings → Questions is copied with its slots into new meetings (Apply on) and new rounds; slots 0 / 100 give 400.
12. At 375px wide, a to-do list doesn't scroll sideways and each item's text has the full row.
13. In the editor, the owner adds an item and gives it to a guest with the assign slot; after Save the guest has it, marked as assigned.
14. An owner saves items with a `section`; a section over 60 characters (or not text) gives 400. Sections survive meeting / round templates,
   their unedited copies (moving an item to another section in the template moves it in the copy) and question presets.
15. At 375px, the owner adds two sections with "＋ Section" in the editor; reopening the editor shows the headers again. A guest sees the
   headers with "0 of 2", items without a section under Other last; taking an item makes it "1 of 2". Folding a section hides its items and
   stays folded after a reload; Mine shows only the guest's items; Still open hides items that have enough people. No sideways scrolling.

## Everyone items · packing lists (built 2026-12-08)
Mockup: `docs/mockups/anonymous-and-packing.html` (part 2). A packing list is a to-do list where some items are for **everyone** (each person
packs their own rain jacket) and some for **one person** (the first-aid kit = an item with 1 person needed).
- **Data (no migration):** item field `each: true` (`validateQuestions`; no `slots` then). Kept by `tplOpt`, `mqSig` (only when set), presets.
  People's own items can't be `each`.
- **Worker (`tasks.js`):** on an `each` item, `done` / `undone` work without taking it first: `done` puts the item in `a` and `done`, `undone`
  takes it out of both. `claim`, `drop`, `assign`, `unassign` on it give 400. `form.taken[qid][oid]` = how many packed it.
  `form.crowd[qid]` = how many people may answer the list (`canAnswer` over the poll's people), for "5 of 7 packed".
  `myTodo` doesn't count `each` items (packing isn't a to-do to nag about).
- **Page:** `tkEachRow` draws an `each` item: a round box (green tick = packed, one tap, no Done step), an "Everyone" pill (`.tk-ev`) and
  "n of N packed" (`tkPacked`, N from `tkCrowd`); no assign slot. The list's sub-line adds "Your bag 3 of 6" (`tkBag`). Still open = items not
  packed by me / still needing people; Mine = items I took plus all `each` items.
  Editor: "People needed" is a select (`tkSlSel`: Any · 1–20 · **Everyone**), in the list editor (`data-qeos`) and the Settings editor (`data-mqtsl`).
  The page mappers (`qFromPreset`, the draft mapper, `qdup`, `mqtOpt`) keep `each`.
- **Lists tab:** to-do lists live on their own poll tab **Lists** (`pollTabList`: always for organisers, for others once the poll has a
  `signup` question; icon `checklist`, count `#ltabn` = items still needing people; layout: "Lists tab: overview → list" below). Questions shows only non-signup questions and is hidden when there are none
  (admins still see it, to add one). One renderer: `qListsMode()` / `qTabQs()` pick the questions, `qHost()` moves the single `#questions`
  element into `qhost_questions` or `qhost_lists`, `qTabsSync()` redraws the tab bar after a list is added or removed. Links and jumps
  (`qTabOf`, the To do strip, `qOpenEditor`, `?tab=lists`, the `task_assigned` push) open the tab the list is on.
  A list is started on the Lists tab only (New list, empty state); a list preset added from Questions moves to Lists. An old
  `?tab=questions` link to a poll with lists and no questions opens Lists (`ATAB_URL`).
- **Presets:** built-in question presets `b_pack`, `b_packcamp`, `b_packhike` (**Packing list**, **Camping packing list**, **Day hike packing
  list**, category `lists` in `PRESET_CATS`; sections, a mix of Everyone and 1-person items). Weekend trip, Holiday and Day hike get the to-do packing list instead of their Docs note / "Bring" list (one home).

### Acceptance criteria: everyone items
- [x] E1 An owner saves an item with `each: true`; it has no `slots`. A guest's own item with `each` is saved without it.
- [x] E2 A guest ticks an `each` item `done`: `form.taken` counts 1, their row has it in `a` and `done`; `undone` removes both.
- [x] E3 `claim` / `assign` on an `each` item give 400. `form.crowd[qid]` counts the people who may answer.
- [x] E4 `/api/me/todo` doesn't count `each` items.
- [x] E5 A meeting / round template keeps `each` in its copies.
- [x] E6 Browser: the owner adds the built-in Packing list preset; a guest ticks Rain jacket and sees "1 of N packed" and "Your bag 1 of …"; People needed sets Everyone. At 375 px in German nothing overflows.

## Lists tab: overview → list, new rows (2026-12-08)
Mockup: `docs/mockups/lists-tab.html` (option B, checklist icon).
- **Tab:** organisers always see **Lists** (also before the first list), guests once the poll has a list. Its own switch in Settings → Tabs is
  part of poll-tabs.md. Icon `checklist` for the tab, the type tile, the To do strip and every "To-do list" button (`usercheck` stays for people).
- **One home:** a list is started only on the Lists tab. The Questions tab's Ask menu and empty state no longer offer "To-do list"
  (the New poll page still does, it has no Lists tab).
- **Empty:** "No lists yet" with starts: To-do list (`data-qtpl="signup"`), Packing list (built-in preset `b_pack`, `data-lsnew="pack"`), From a preset,
  and Describe it (✨, when AI is on).
- **✨ Generate with AI** (header button + the empty state's Describe it, organisers): the Questions tab's panel (`qAiPanel`) in lists mode
  (`P.qai.lists`): it sends `kind: 'lists'` to `questions-text`, whose lists prompt writes only `signup` questions: `options` = items one person
  takes, `everyone` = items each person brings (saved as `each` items, listed first). Rows show "{n} items" and the first items, no questionnaire
  switch; Change it works as on Questions. Adding opens the first new list. Generate a poll keeps `everyone` too (as `each` options).
- **Open list ⋯ menu:** "Edit list", no drag grip (the open list stands alone; Move up / down order the overview). The card doesn't clip it
  (only the overview has `overflow:hidden`).
- **Overview** (`lsOverview`, two or more lists): one row per list: tile, name, a yellow pill with what is still mine ("1 for you" / "2 to pack"),
  or a green "All done", the progress text and a bar (`lsProg`). Tapping opens it (`P.lsOpen`, not saved; `data-lsopen`); the back button returns.
  One list opens straight away, without a back button. From 900 px wide the overview and the open list sit side by side (the first list is open).
- **Open list** (`lsDetail`): tile, name, help line, ⋯ menu, a progress bar, then the list.
- **Rows** (`qTasks`, everywhere a to-do list shows): state on the left, text with who / how many under it, one action on the right.
  - free: dashed box, "I’ll do it" (`claim`); someone else's with room: their avatar, "Me too"; full: "Full".
  - mine: a box I tick done / untick (`done` / `undone`); × drops it (`drop`), not on items the organiser gave me (a lock shows instead).
  - Everyone items: round tick (packed), "n of N packed", the Everyone pill.
  - organisers: dashed person-plus (`data-tkpick`) on items with room or with assigned people.
- **Filter** All · Still open · Mine sits above every list with three or more items, Mine with my count.

### Acceptance criteria: Lists tab
- [x] L1 An organiser opens a poll without lists: the Lists tab is there with the empty state; a guest sees no Lists tab. The Questions tab offers no To-do list.
- [x] L2 Packing list in the empty state adds the built-in packing list and opens it.
- [x] L3 With two lists the tab shows the overview; tapping one opens it, back returns to the overview. With one list it opens directly with no back button.
- [x] L4 A guest takes a free item with "I’ll do it", ticks it done with the box, unticks it and drops it with ×.
- [x] L5 At 375 px in German nothing overflows on the overview, an open list and the empty state; at 1200 px overview and list sit side by side.
- [x] L6 ✨ on the Lists tab sends `kind: 'lists'`, shows the drafted list with its item count, and adding it opens the list with its everyone items.
  The Worker keeps only lists and returns `everyone` apart. The open list's ⋯ menu shows fully at 360 px, says "Liste bearbeiten" and has no grip.
- Tests: `e2e/lists-tab.spec.mjs` (L1–L3, L5, L6), `test/ai-lists.test.js` (L6, Worker), `e2e/tasks.spec.mjs` (L4: take, tick, assign, locked item).

## Compact rows, grouped by who, templates, batch edit (2026-12-09)
Mockup: `docs/mockups/todos-compact.html` (option B). Replaces the section headers and the Packing list start above.
- **＋ New list / empty state:** Empty list (`data-qtpl="signup"`), **From a template…** (`data-lstpl` → `lsTplOpen`), Describe it (✨).
  Packing lists are only templates now (no `data-lsnew`). The template sheet is the preset sheet (`prsOpen` with `ctx.lists`, `prsLMode`):
  title "Templates", only presets with a to-do list (built-ins and my own, also poll presets with a list), chips only for categories that have one,
  each row shows its first items and count (`lsTplSum`), the preview shows Everyone / one person counts, sections and the items (`lsTplPrev`).
  Use (`lsTplUse`) adds only the preset's lists and opens the first.
- **Rows (`qTasks`):** 44 px. Left: box I tick (mine), round tick (Everyone item), green box (everyone who took it is done), dashed (room), faint (full).
  Under the text (`.tk-sub`): the section as a tag (`.tk-tag`), "1 more needed", "assigned" (`.tk-by`, any assigned person). Right: who has it as
  avatars (`tkAvs`, names in the title), the organiser's person-plus, then I'll do it / Me too / × / lock. Everyone items show "4/5" packed (`.tk-pn`).
- **Grouped by who:** Everyone brings (`each`, sorted by section, count "Your bag a of b") · You · each person (in order of first item) ·
  Taken (others when names are hidden) · Nobody yet. An item two people share is under both. When everything is under Nobody yet there are no
  headers. Groups fold (`[data-tksec]`, `tkfold:<poll>` = `qid:group`). The All · Still open · Mine filter stays.
- **Select mode (organisers, `P.tksel = { q, ids }`):** ◎ (`data-tkselon`) next to the filter. Rows get a round select box (`data-tksel`), a heading
  selects all its items (`data-tkselg`), the tools line shows × · "n selected" · All / None; Escape leaves. The action bar (`tkABar`, fixed at the
  bottom) has **Give to…** (cap `manage`; the person picker without a limit, pre-ticked = people who have all selected items; `tkSetPeople` per
  item), **Everyone** / **One person** (sets `each`, or back to 1 person), **Section** (a menu: existing sections, New section…, No section) and
  **Delete** (confirm). Everyone / Section / Delete change `q.options` through `saveQuestions` (`tkEditOpts`); people's own items are deleted with
  `remove`. Each action ends select mode.
- **Paste:** pasting two or more lines into "Add items, or paste a list" adds one item per line (`tkLines` drops bullets, numbers, boxes).
  Organisers add them to the list, nobody has them yet, People needed from the stepper, up to 40 items (`MAX_Q_OPTIONS`); others add them as their own items one by one.

### Acceptance criteria: compact rows and batch edit
- [x] B1 With items taken, the list shows group headers by who (person, Nobody yet); sections show as tags. (`e2e/todo-batch.spec.mjs`, `e2e/todo-sections.spec.mjs`)
- [x] B2 Pasting three lines adds three untaken items, bullets removed.
- [x] B3 Select two items → Everyone: they move under Everyone brings as Everyone items.
- [x] B4 A heading selects its items; Give to… a guest gives each selected item to them.
- [x] B5 Section → New section… tags the item; Delete removes it. At 375 px in German nothing scrolls sideways.
- [x] B6 From a template… shows only list templates with a preview; Use adds the Packing list and opens it. (`e2e/lists-tab.spec.mjs`)

## Amounts: how many are needed, also per person (2026-12-09)
Mockup: `docs/mockups/list-amounts.html` (option A).
- **Data (no migration):** item fields `amt` (1–999), `unit` (up to 20 characters, only with `amt`) and `per: true` (per person; not on
  Everyone items, where the amount is what each person brings). `validateQuestions`; kept by `tplOpt`, `mqSig` (only when set), presets and
  the page mappers (`tkAmtKeep`: `qFromPreset`, the draft mapper, `qdup`, `mqtOpt`). People's own items have none.
- **People count:** `form.crowd[qid]` is now sent for every to-do list (how many may answer it), so per person = `amt × crowd`.
- **List rows** (`tkAmt`): the sub-line starts with a blue chip (`.tk-am`, # icon) with the total ("16 Flaschen"), then "2 pro Person" (tip:
  "2 per person × 8 people in this list"), and with several People needed what each brings ("je 8"). No people yet: the chip shows the
  per-person amount and "pro Person".
- **Editor** (`tkAmEd`): a dashed # chip after People needed (blue with the amount once set, e.g. "2 Flaschen / Pers.") opens a small box
  (`.tk-amd`): stepper, unit, **Insgesamt | Pro Person** (hidden for Everyone items), the result line ("= 16 Flaschen für 8 Leute in dieser
  Liste") and **Keine Menge** / **Fertig**. Read back on Save (`tkAmEdRead`); `tkAmSync` keeps chip and result line live.

### Acceptance criteria: amounts
- [x] A1 An item with an amount in total shows it as a chip; with 2 people needed also "je 10". (`e2e/todo-amounts.spec.mjs`)
- [x] A2 In the editor the owner sets 2, Flaschen, Pro Person; the chip says "2 Flaschen / Pers." and the result names the people in the list.
  Nothing scrolls sideways at 375 px in German.
- [x] A3 After Save the item has `{ amt: 2, unit: 'Flaschen', per: true }` and the row shows 2 × `form.crowd` and "2 pro Person".
- [x] A4 Keine Menge takes the amount off again.
- [x] A5 Amounts 0 / 1000 and units over 20 characters give 400; a unit or per person without an amount is dropped; Everyone items drop
  `per`. Meeting templates, their unedited copies (changing the amount changes the copy) and presets keep amounts. (`test/todo-amounts.test.js`)

## Lists apart from questions · lists for every meeting (2026-12-09)
Mockup: `docs/mockups/meeting-lists.html` (option A plus the push). Example: a band; every Rehearsal everyone brings headphones, Leo the mic,
Matze amp and guitar.
- **Apart from questions (page and Worker; storage unchanged, lists stay `signup` items of `instances.questions` / the template lists):**
  - The question editor's type picker never offers To-dos, and a list's editor has no type picker, no questionnaire and no Required.
  - `validateQuestions` drops `grp` on lists (never in a questionnaire); ⋯ Move to isn't offered on lists.
  - Settings → Questions / New poll → Questions offer no lists (`MQT_KINDS`). Lists have their own section **Lists** (Settings and New poll):
    boxes `sl` / `rl` (Settings) and `nl` / `nrl` (New poll) of the same mqt engine (`mqtLp`, `mqtB` = the question box's prefix). Both boxes save
    into the same `meet_questions` / `round_questions` (`mqtOf` splits, `mqtJoin` joins, questions first). The Worker counts questions and lists
    apart: up to 8 + 8 for meetings, 10 + 10 for rounds (`tplLimit`).
  - `qLinked` (a meeting's Questions tab) leaves lists out (`lsLinked` has them); the poll header shows "1 list" apart from "n questions".
- **Who per item in a list template** (`mqtWhoSel`, Settings only, where the poll has people): Everyone (`each`), Up for grabs (any number),
  1–20 people needed, or **given to** one person of the poll: option field `to: [pid]` (`validateQuestions`, `TO_MAX` 20, slots at least
  `to.length`; kept by `tplOpt`, `mqtOpt`, counted by `mqSig`). On phones Who goes under the item's text.
- **Copies give the item to them** (`src/bring.js`): `tplAssignDiffs(before, after)` compares the `to` of template copies (`mtpl` / `tpl`) and
  `applyTplAssigns` writes it into form_answers like an organiser's assign (`a` + `by`), with no event or email. Called after
  `storeMeetDefaults`, `insertInstance` and `addNewRoundQuestions`. A person taken off a template item loses it unless they ticked it done.
- **Bring tab** on the meeting card (`mTabs(m, det, qs, br)`, key `b`, `lsMeetBlock`, `[data-mbr]` redrawn by `qMeetRefresh`): the lists linked
  to the meeting (`lsLinked`), each drawn by `qTasks` (prefix `mb<id>_`). The amber count (`lsTabN`, `lsMeetTodo`) = my items not done plus
  Everyone items I haven't packed. An untouched card opens on Questions when I have some to answer, else on Bring when I have something to bring;
  decided once my answers are known (`mTabRecheck` after `loadForm`). Not in the meeting editor.
- **What-to-bring push** (`notifyBring`, hourly cron): for each meeting (each date of a repeating one) with linked open lists that starts in the
  next 6 hours (`BRING_LEAD`, meeting time read as UTC wall clock; all-day = the evening before), each person with an account and something
  left to bring gets one `bring` event (type `meetings`, `TAGGED_KINDS`, tagged = them, name = the items, ref `{ k: meeting:date, d, t }`;
  deduped per person and date). Text "Pack for Rehearsal, Friday …: Headphones, Mic". Bell icon `checklist`. Guests without an account get none.

### Acceptance criteria: lists apart, lists for every meeting
- [x] M1 A list template item with `to` is saved with slots ≥ 1; each copy for a fitting meeting gives it to that person (`a` + `by`), no
  `task_assigned` event; moving the item to someone else in the template moves it in the copy, except for a person who ticked it done. (`test/meeting-lists.test.js`)
- [x] M2 8 questions + 8 lists for meetings save, a 9th list gives 400; a list sent with `grp` is saved without it. (`test/meeting-lists.test.js`)
- [x] M3 A person with an item gets one `bring` event (their items and unpacked Everyone items) when the meeting starts within 6 h; someone
  with everything packed gets none; a second cron run adds nothing. (`test/meeting-lists.test.js`)
- [x] M4 Browser (360 px, German): Settings → Questions offers no list; Settings → Lists adds "Probe" for Rehearsal with Everyone / Leo /
  Matze / Up for grabs items, nothing scrolls sideways, the copy is linked to the meeting. Leo's card opens on Mitbringen with 2, the mic is
  locked as his, ticking it makes 1; the card has no Questions tab. A list's editor has no type picker and no Required. (`e2e/meeting-lists.spec.mjs`)
