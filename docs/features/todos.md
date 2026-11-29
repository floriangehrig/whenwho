# To-dos (sign-up lists)

"Who brings which side to the barbecue?" A to-do list is a question of type `signup` in a round's Questions tab.
People take items themselves, anyone who may answer can add their own item, and organisers can assign items to people.
Internal names avoid the existing To do card / strip (`todo*`, `td*`): the type is `signup`, events and mail are `task_*`, and the endpoint is `/tasks`.

## Data (no migration)
- **Question** (`instances.questions`, `validateQuestions`): `{ type: 'signup', options: [{ id, label, slots? }], add, …usual fields }`.
  - `slots` is 1–99. Empty means any number of people.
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
- `qBody` → `qTasks(q)`: one live view for Fill in and Results. Each item row (`.qopt.tk`, a grid) shows:
  - **I'll do it** / **Drop** as the box + text (`.qpick`; a lock instead of the tick on items the organiser gave me)
  - one status on the right (`.tk-st`): my **Done** toggle (`.tk-d`) on items I took, else "Done" when everyone ticked it, else the slots
    counter ("1 of 2 left" / "Full", `.tk-n`)
  - on the line under the text (`.tk-ps`): chips of the people who took it (✓ done, person-plus = assigned), my slots left, and for
    organisers a dashed **+** (`[data-tkpick]`, "Assign to…" when nobody has it) and × for items that can be removed

  The **+** opens the person picker (`tkPickOpen`, dialog `#tkpdlg`: a bottom sheet on phones, search from 7 people, multi-select up to
  the slots, `P.qparts`). Done assigns the newly ticked people and takes off the unticked ones (`tkSetPeople` → `assign` / `unassign`).
  "Add a to-do" (with a slots stepper) sits at the bottom. Every tap calls `/tasks` right away (`qTaskAct`). A 409 shows a toast and redraws.
- **Editor:** the type **To-dos** has per item: text, People needed (slots) and, for organisers outside the New poll page, an assign
  slot (`[data-qeas]`, avatars of who has it) that opens the same picker. Picks wait in `P.qedit.asg = { oid: [pid] }` and are applied
  after the list is saved (`qeAsgSave`, also for new lists and new items). Plus the "People can add their own" switch. Items / options
  sit in one box of 48px rows; on phones the switches are a one-column list. Tile icon ✅ "To-dos". `qSummary` shows "3 of 6 taken".
- **Your part:** `todoList` / `todoSteps` key `tasks` ("To-dos · n") jumps to the first list with an open item. The home To do card handles the kind `tasks`.

- **Phones (≤ 560px):** the item's text takes the whole first line; my Done goes under it, then the people line (36px touch targets).
  In the editor, an item's slots / assign / × go on a second line under its text. The add row (`.qadd.tkadd`) puts People needed and ＋
  under the text field.

## Templates
Questions for every new meeting (`meet_questions`) and for every round (`round_questions`) can be To-dos lists (Settings → Questions, mqt engine).
`tplOpt` in the Worker keeps each item's `slots` in the templates and in every copy (`roundQuestionCopies`, `applyMeetDefaults`); `mqSig` counts
slots only when set, so older signatures stay the same and unedited copies follow slot changes. Test: `test/template-todos.test.js`.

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
