# Questions and questionnaires

Per-round forms, AI generation, reminders, after-meeting questions, questions in meetings and in every round.

- **To-do lists** (type `signup`, "who brings what") are stored with the questions but kept apart from them everywhere people see them
  (no To-dos type in any question menu or editor, never in a questionnaire, own Settings → Lists section): see [todos](todos.md) → Lists apart from questions.
- **Questions** (0022, 0023): a small form per round. `instances.questions` = the organiser's questions (`validateQuestions`, order = list order):
  `type` `radio` | `check` | `select` | `rating` (`rating.max/lo/hi`) | `short` | `long` | `yesno` (`count`); choice types have `options`,
  `place` (place search, map links, **Use as place** sets the linked meetings' location), `add` (people suggest options); `req`, `vis`
  (`all` | `owner`), `closed`, `repeat` (series: copy into new rounds, default on). `link` = `{ to: 'poll' }` or `{ to: 'meetings', ids, each? }`
  (meetings incl. proposed options; `each` = per date of a repeating meeting, answers `{ "YYYY-MM-DD": value }`). `who` = `{ mode: all |
  people (pids) | meeting (invited to the linked meetings) | free (marked y / if needed at their time) }`, enforced by `canAnswer`.
  Answers live in `form_answers` (0023; one row per person per round, `extra = { a, add }`, guests have their own `edit_hash`), apart from the
  availability: `GET|PUT|DELETE /api/polls/:id/instances/:iid/form` (`fid` + `x-form-key`, or `rid` of their availability answer; accounts by
  session). `GET /api/polls/:id` sends `form = { added, rows }` (rows filtered by `extraFor`, same visibility as answers). Old 0022 shapes are
  normalised by `normQ`; `responses.extra` is no longer used.
  Page: the **Questions** tab only (`renderQuestions`), no Fill in / Results switch: each question shows what fits (`qMode(q)`):
  - **form** (nothing sent yet, or being changed): controls without counts; guests give a name above the list.
  - **result** (sent, closed, another date's window is over, or for other people): strip "You: …" with a pen (`.qmine`, `data-qchg` = Change answer, only when
    it can be changed), then bars, rating averages or text lists. Answers I may not see: strip only. Change shows Update and Cancel (`data-qchgx`, `qUndoOne`:
    only this question goes back, other unsent answers stay).
  - **live** (organisers, `isAdmin`; to-do lists): controls and everyone's answers together, always. Organisers still use Send / Update.
  Only **sent** answers count: `P.form.sent` (copy of `extra` from `loadForm` / `qSend` / `qTaskAct`), `P.form.chg` = questions being changed. A question with an
  unsent change (also from a meeting card) is a form. `qSend` reloads the poll before the row flips, so the result includes the new answer. The Send bar shows
  only while something is unsent; "Remove my answers" is next to "Answering as". Counts before answering are only hidden on the page (meeting cards show them).
  The organiser's Edit question is in ⋯ (the pen is Change answer). Test: `e2e/question-merged.spec.mjs`.
  Also in the tab: compact view, organiser editor inline (`qEditor`, popup fields `qDd` for type / applies to / who; `qeRead` then `qeRerender`),
  ⋯ menu and drag (`data-qgrip`) to reorder.
  **Questionnaires**: items `{ type: 'group', label, icon, help, link, who }` in the same list; a question joins one with `grp` and takes its
  `link` / `who` (resolved in `questionsOf`) unless `own: true`. `GET` sends `instance.groups`; the page saves `[...groups, ...questions]`
  (`saveQuestions(list, gs)`), shows them as collapsible cards (`qGroupCard`, collapsed ones in `qgc:<poll>`), drag or ⋯ Move to between them.
  **Generate with AI** (✨ in the Ask ▾ menu / empty state, organiser only): `POST /api/polls/:id/instances/:iid/questions-text` `{ text }`
  sends the text and the poll title to Workers AI and returns draft questions in the page's shape (`{ group: {label, icon} | null, questions }`,
  no ids, nothing stored). The page (`qAiPanel`) lists them to pick, optionally as a new questionnaire, and saves with `saveQuestions` (Undo).
  Shares the `AI_PER_DAY` cap. With `kind: 'lists'` (the Lists tab's ✨) it writes to-do / packing lists only (todos.md).
  Under the drafted list, **Change it** ("drop the rating, add one about diet") sends the ticked questions as `draft` and replaces the list (Undo = the list before).
  **Remind** (one button for everything open: ringing bell `data-remind` in the poll header next to 🔔 and Remind in the People tab toolbar,
  `remindOpen`, dialog `#rmdlg`, manage only, `remindOk`): `GET|POST /api/polls/:id/instances/:iid/remind { kinds, message? }` (`remindRound`;
  `roundTodos` = per person (no owner / admin / editor) `avail` / `questions` / `vote` (`openVoteGroups`, shared with `myTodo`) / `after`, same rules
  as To do). GET = counts + names per kind for the dialog's checkboxes. POST groups people by their open items: accounts get a `todo_remind` event
  (type `questions`, `tagged`, ref `{ k, n }`, push URL tab = first item), guests with an address `todoMail` with their personal link. Shares the
  `qremind` 10-min throttle. The People tab's old "Email N who haven't answered" (`invite { remind:true }`, API kept) is only the mail-app fallback now.
  **Remind one question** (⋯ Remind who hasn't answered on a question, `qRemindOpen(q)`):
  `POST /api/polls/:id/instances/:iid/questions/remind { qid?, message? }` (`remindQuestions` → `sendQuestionReminders`; one per poll per 10 min,
  `login_attempts` kind `qremind`): people (no admin / editor role) with `pendingQuestions`; accounts (also guest rows whose address has one) get a
  `question_remind` event (type `questions`, `tagged` = them, `TAGGED_KINDS`), guests with an address `questionsMail` with their personal link
  (`&tab=questions`, mail quota). 0040: `polls.remind_questions` (Settings → Email → Questions too, needs Reminder) sends the same on the
  reminder day from the cron (`remindQuestionsDue`, once per round via `instances.q_reminded`, reset with the reply-by date).
  **After-meeting questions**: `link = { to: 'after', ids?, last?, when?, days? }` (no ids = every confirmed meeting of the round) are asked once per
  meeting (each date of a repeating one) in its window (`occWindow` / page `qOccWin`): after (default) = opens `days` (0–30) after it ends and stays
  open; `when: 'before'` = opens `days` before it starts (0 = on the day) and closes when it starts (editor: Before / After each meeting + days);
  answers `{ "<meeting id>:<YYYY-MM-DD>": value }`. The hourly cron's `notifyQuestionOpens` logs a `question_open` event (type `questions`)
  when one opens, to the accounts that may answer (`tagged`; empty = everyone; deduped by `poll_events`, meeting times read as UTC). `last` = only the newest one
  can be answered (older ones close). The Worker doesn't know the time zone, so `afterOccs` allows 14 h either way (`TZ_SLACK`) and the page
  shows the exact ones (`qOccs`); `GET .../form` sends `occ` (the dates I may answer, checked per meeting by `canAnswerAt`). They stay
  answerable in a closed round (`saveForm` `onlyAfter`); series copies keep them as after-questions. On open, `qAfterPrompt` asks the newest
  unanswered one of the last 14 days in a sheet (Skip = localStorage `qskip:<poll>`); `GET /api/polls/:id` sends `prevAfter` (the round
  before) so a meeting there opens that round. A meeting card's Questions tab groups its questions under Right away / Warm-up / Afterglow headings once it has before / after ones (`qAfterAll`):
  open ones as rows (`qAfterRows` → `qAfterOpenRows`: "Before / After the meeting", Rate / Answer while open; a tap opens it in Questions), ones that open
  later greyed with "Opens {when}" (left out when Not open yet is Hidden, for people answering); rating results show the average per meeting.
  Questions and questionnaires have an optional `icon` (one emoji, `emojiIcon`; picker `qIconDd` with defaults `Q_ICONS`). The Answers tab is called **Availability** (key `answers`).
  **Sections in the Questions tab** (`renderQuestionsTab`, `qSections`; no grouping choice): **Whole poll** (DE *Ganze Umfrage*; whole poll, or the linked meeting is gone), **Every round** (series' every-round copies),
  one section per meeting by date (also before / after questions about it, and to-do lists linked to it; key `m_<id>`), then the ones about several meetings (`many`, `manySec`): **After each meeting** when all are after-meeting
  questions, else **Across meetings**; its summary says All meetings or how many.
  `qLinkKey(link)` decides, with the questionnaire's link via `qLinkOf`; before / after *every* meeting counts as the one confirmed meeting when there is
  only one. Questionnaires stay whole, as their own card after their section; live to-do lists not about one meeting are sections of their own after
  everything (`qTkOwn`, `qTkSec`, key `t_<qid>`). Rows keep the organiser's order and don't move when answered.
  **State is on the row** (`qRow` with `qState(q)` → live / upcoming / closed): ✓ and `You: …` (answered), clock and "Opens {when}" (upcoming, folded until
  tapped), lock and `closed`. Headers show "n to answer" (amber) or ✓ (for organisers: of the questions meant for them, `qForMe`), else the count.
  **Done group** (mockup docs/mockups/questions-closed-fold.html, option A, 2026-12-09; `qDoneSplit`): a meeting's section moves into one folded
  group at the bottom (`[data-qdone]`, *Erledigt*, body `#qdone_b`, newest meeting first) once the meeting is over (`meetOver`) and none of its
  Afterglow questions is still open; other sections hand over their closed questions and fully closed questionnaires (key `<key>_x`). Sections
  there start folded, greyed, without the amber "to answer" pill. The group is folded by default (localStorage `qdone`), open when nothing else
  is left; `secShow` opens it. Test: `e2e/question-sections.spec.mjs`.
  Sections are cards like the home page's (`pSec` = `hsCard`, `#qs_<key>`, fold state in localStorage `qsec:<poll>`). Default fold (`qSecDef`): everything in it is closed or
  still to open; worked out once per round (`P.qsecDef`). Forms and live rows (and every row in Compact: in the tab header, with to-do lists a chip in the
  filter bar) open one at a time (`P.qopen`, starts at the first unanswered, `qShow(id)` opens one); results start all open (`P.qshut`). Under an open form
  or live row (`qNextBtn`): **Send and next** / Send (`qSend`, then the next unanswered; the answered row stays open with its result), or **Next** without
  sending while a required question elsewhere is still empty.
  Reordering (drag, arrow keys, ⋯ Move up / down: `qMoveBy`, `qGroupMoveBy`) stays within a section
  (`qZone`) and never changes a link. The New poll page (`d.draft`) keeps the flat cards (`qCard`). Tests: `e2e/poll-sections.spec.mjs`, `e2e/question-sections.spec.mjs`.
  **By person + filters** (page only, only with to-do lists): the filter button (`data-qgshow`, `P.qgshow`; also shown pressed while a filter is on, tapping
  it again clears them) opens `qGrpBar`: **By person** (`data-qgrp`, when the rows are visible; `qByPerson`: to-do items as rows `.qtk-r` under
  Unassigned / You / each person, then Other questions; a row jumps to the item in its list) and filter chips (`Q_FLT` on questions, `TK_FLT` on items
  By person): To answer (To do) · Mine · Unassigned · Done, shown only when they match something or are on. Saved in localStorage `qgrp:<poll>` =
  `{ g: 'person' | '', f }`; ignored in polls without to-do lists. Test: `e2e/question-groupby.spec.mjs`.
  **Clusters and names** (mockup option A, 2026-12-02; renamed 2026-12-07): **Whole poll** (key `poll`, one-time questions;
  sub = round label · "This round" in a series), **Every round** (key `round`: a series' every-round copies, `tpl`; sub = round label · "fresh every
  round"), then a **Meet-ups** label (`.qs-gh`) above the meeting sections. A meeting section with before / after questions groups its rows by when they
  open (`Q_TIMS`, `qTim(q)`): **Right away** (linked to the meeting), **Warm-up** (before it), **Afterglow** (after it), each with a heading (`qTimHead`:
  chip + "2 days before" when all open alike); folded, it shows the chips with counts (`qTimChips`, grey when nothing in it is open yet).
  **Not open yet** (0047 `polls.hide_later`, sent to everyone as `poll.hideLater`; Settings → Questions, `laterRow`, segmented Greyed out / Hidden):
  greyed out (default; `.qrw.late` / `.mqx-q.qlate`: outlined clock tile, muted title, "Opens {when}") or hidden from people answering (`qLaterHid`;
  organisers always see them). Display only: the questions still come in `GET`. Test: `e2e/meeting-templates.spec.mjs`.
  **Questions in meetings**: questions linked to a meeting are embedded in its card and in vote option rows (`qMeetBlock`, wrapper
  `[data-mqx]`). On a card (`.mqx.c`) they are the row's **Questions** tab (meetings.md), each with title,
  summary sub-line and answers, separated by hairlines; a question folds to one line by tapping its head (`data-mqopen`, choices kept in
  `mqf:<poll>`). Untouched: only the first one still to answer is open (`mqFirst`), all folded in vote rows. People answer there with the counts showing (`qBody(q, true, px, live)`,
  `px` = id prefix so the tab and the card don't share ids) and Send (`qSend`); guests with no name yet get Answer → Questions tab.
  Meeting invitation emails and copy / share texts list a meeting's open linked and before-meeting questions with an Answer link (meetings.md).
  On a meeting card the organiser edits them in the card's editor (one ✎, see meetings.md), **Questions** tab (`qMeetManage`, `[data-mqx][data-v=e]`):
  one row per question (tap to edit, ⋯) and **+ Ask something** (`qMeetAsk(m, true)`: place vote, choice, yes/no, text, rating, from a preset via `qPresetAdd(pr, mid)`).
  Vote option rows keep Ask ▾ and ✎ in the row. Both open the editor in a sheet (`qOpenEditor(q, mid)` → `P.qedit.inMeet` → `qeSheet`, meetings.md).
  `renderQuestions` draws the tab (`renderQuestionsTab`, without the editor when it's in the sheet), then `qeSheet` and
  `qMeetRefresh` (only the `[data-mqx]` blocks, focus kept by `keepFocus`).
  **Questions for new meetings** (0033 `polls.meet_questions`, like `meet_location` / `meet_note`): up to 8 templates (questions without
  link / who, with a stable id, `meetQuestionTpls` in the Worker, sent as `meetQuestions`, editors only; also in presets). Edited with one small engine
  (`mqtBox` / `mqtDraw`, live list `MQT[pre]`, `data-mqt*`; a headed list of rows, one open at a time (`mqtOpen` / `mqtOpenI`), new ones open, an invalid one opens on Save (`mqtErr`)) in Settings / New poll → **Questions** (`meetQsRows`, shown for every poll; Meetings keeps
  location, description, auto-create and Apply) and Plan new → Details
  (`#dm_qs`, `P.dmeta.qs`, pre-filled from the poll). `saveDrafts` checks the 30-per-round limit first, then adds one question per template
  for each new meeting, or one linked to all of them with **One question for all** (`dm.qOne`) (`mqtQuestions`).
  **Templates are the one home of meeting questions** (2026-12-07): they always apply, with or without **Apply to all meetings**
  (0039 `polls.meet_apply`, switch in `meetDefRows`, now only for location / description: empty or the old default → the new one).
  The Worker (`applyMeetDefaults`, stored by `storeMeetDefaults` / `syncMeetDefaults`) gives every fitting meeting one copy per template
  (`mtpl` = template id, `mh` = `mqSig` of the version copied; within 30 per round); the planner adds none itself (`dmQs` is empty).
  Runs on settings changes (`updatePoll`), `resyncAutoMeetings`, `insertInstance`, `updateInstance` meeting saves and `GET` of an open round
  (`qOnly`, so older rounds catch up). Rules:
  - **Which meetings a change reaches** (`meetScope` sent with `meetQuestions`; radios `mscBox`: in Settings `s_msc`, shown once a template differs
    (`sMscShow`), and in the editor `qe_msc`): `new` = planned copies keep their version (lose `mh` = frozen; the templates' server-only `skip` gets the
    last 3 rounds' meeting ids so they get no copy either), `upcoming` (default) = copies of meetings from today on in open rounds, past ones freeze,
    `all` = every round (last 60), past meetings too. `changedTpls` finds the templates that differ (`tplKey`, ignoring `skip`).
  - Past meetings (`meetPast`) never get new copies, except with `all` for a changed template.
  - Frozen copies (no `mh`) stay as they are until their template changes again in scope. Copies of removed templates / deleted meetings / meetings that
    no longer fit go unless answered (`answeredQids`); an answered copy whose template changed type freezes instead.
  - A copy deleted by hand (`updateInstance` → `skipDeletedCopies`) adds its meeting to the template's `skip` (max 300) so it doesn't come back.
    `skip` never leaves the Worker (`publicPoll` drops it).
  - A loose question about one meeting with a template's type and label (trimmed, any case) is adopted as its copy (old planner copies).
  **When a template opens and for which meetings**: `open` = `'before'` | `'after'` (none = right away, when the meeting is made) with `days` 0–30,
  `meets` = meeting titles (none = every meeting; titles so the same meetings get it in every round; a meeting without a title goes by the poll's).
  Edited in the row (`mqtWhen`: Opens Right away · Before · After + days, `data-mqtopn` / `data-mqtdays`; Applies to All · Pick meetings + title chips,
  `data-mqtmall` / `data-mqtmeet`, Settings only, titles from `mqtTitles`). To-do lists are always right away. Copies get `tplLink` (Worker) / the same in
  `mqtQuestions` (page): an after-meeting link `{ to: 'after', ids: [meeting], when?, days? }` or `{ to: 'meetings', ids }`; `tplFits` / `mqtFits` skip
  meetings that don't match. `applyMeetDefaults` moves an unedited copy's link when the timing changes and drops unanswered copies of meetings that no longer
  match. Test: `test/meeting-templates.test.js`.
  **Moving questions** (editor **Applies to** / *Gilt für*, `qEditor` link menu; `P.qedit.scope` = `link` | `round` | `meet`): **Whole poll** (sub This
  round / Once), **Every round** (series, managers), **Every meeting** (managers; shows `qeTplBox` = Opens + Meetings via `mqtWhen('qe', e.tp)`,
  `MQT.qe`) and **Only these meetings · This round only** (meeting checkboxes). The scope radios show for Every meeting and when editing a template's copy
  (`qeScopeBox`). Saving a move (`qeMoves` → `qeMove`) changes the lists: into Every meeting = a template (an existing one keeps its id; the round template
  it came from goes; the original question goes, or closes if answered); out of it = the template goes and the edited copy becomes one question (link
  poll, who Everyone); into Every round = `qToRoundList`. Editing a copy of a template edits the template (no ⋯ Ask in every round on copies,
  `qRepMenu`). Test: `e2e/meeting-templates.spec.mjs` (moving a question).
  **Questions in every round** (series): a question with `repeat !== false` is copied into the next round (`insertInstance`; editor switch
  `qe_rep` “Ask again in the next round”, off for new questions asked in a meeting (`data-mqnew`); ⋯ Ask in every round / Only this round; no tag on the rows). 0035 `polls.round_questions` = up to 10 templates
  with stable ids (`roundQuestionTpls`, sent as `roundQuestions`, editors of a series; presets too), edited in Settings → Questions (below the meeting
  questions) and New poll → Questions (Recurring) with the same mqt engine (prefix `r` / `nr`, `roundQsRows`). Every new round gets fresh copies marked `tpl` = template id
  (`roundQuestionCopies`, skips ones the round has by `tpl` or same label); `tpl` copies aren't repeat-copied, so changing or deleting one
  round's copy doesn't change later rounds. Saving the list adds new templates to the current open round too (`addNewRoundQuestions`).
  ⋯ Add to every-round list (`qToRoundList`) moves a question into the list. **Placeholders** `{month}` / `{dates}` (also `{monat}` /
  `{zeitraum}`) in a question's label / help are stored raw and filled in per round: page `qTokData` in `api()` keeps `_raw` and shows
  `qTx(...)`; `qRawOf` puts the raw text back before saving / editing / presets. Worker `roundText` (event names, meeting descriptions).
  Editor chips ＋ Month / ＋ Dates (`qTokChips`, `data-qtok`, inserted into the last focused field of `[data-qtokscope]`) with a preview.

## Anonymous questions (2026-12-08)
Mockup: `docs/mockups/anonymous-and-packing.html` (part 1). "Rate the evening" or touchy topics: answers are shown, never who gave which.
- **Data (no migration):** question field `anon: true` (`validateQuestions`), for every type but `signup`. Answers stay in the person's own
  `form_answers` row (so they can change or delete them), but no endpoint, email, export or description ever pairs them with a name.
- **Lock:** once someone has answered (`answeredQids`), `anon` can't be turned off: the Worker keeps it on (no error, the editor shows the
  switch locked). A template copy that has answers and whose template turns anonymous off freezes instead (like a type change).
  Templates (`meet_questions`, `round_questions`) and presets keep `anon`; `mqSig` counts it only when set.
- **`GET /api/polls/:id`:** rows' `extra` never carries anonymous questions (`extraFor`; everyone, the owner too). Instead `anonAnswers` sends `form.anon = { qid: [values] }`,
  shuffled, under the usual visibility (`vis: 'owner'` → organisers only, `hide_results` → organisers only). Fewer than `ANON_MIN` (3)
  answers: only `form.anonN = { qid: n }`. Per-date / after-meeting answers (maps) are cut per key: a key with fewer than 3 answers is left out.
- **Elsewhere:** meeting descriptions (`answerTexts`) show anonymous questions as totals only (never `name: value`, nothing under 3 answers);
  the account export (`exportMe` → `withoutAnonymous`) drops other people's anonymous answers from polls I own; `qanswer` events and Remind still say *who*
  answered, never *what*.
- **Page:** sub-line chip "Anonymous" (eye-off icon) on the row; under an open form "Nobody sees that this is yours, the organiser neither."
  `qAnswers(q)` reads `form.anon` for anonymous questions (`qAnonAnswers`; `qAnonWait`, `qAnsCount`): my own answer first as **You** (from my sent answer, one equal value taken out of
  the list), the rest without names; no "who" lists or name tooltips on bars. Under 3: "Results show once 3 people have answered" with dots.
  Editor: switch **Anonymous** (`qeAnonTog`, `qe_anon`) with ⓘ tip in the settings list, not for To-dos, disabled and on once answered. By person skips them.
- **Privacy policy:** one sentence that anonymous answers are stored with the person (to change or delete them) but shown to nobody
  with their name; bump `PRIVACY_UPDATED`.

## Summary table (questionnaire results, 2026-12-08)
Mockup: `docs/mockups/anonymous-and-packing.html` (part 3, option G). A questionnaire with 2+ questions, none of them a to-do list or waiting for my
answer (`qMode` ≠ form; organisers' live rows count as results), and 3+ answers to one of them shows `qSumTable` instead of its rows (`qSumOn`):
a head with the answer count (eye-off when all are anonymous) and **Show questions**, then one row per question (`.qsum-r`, `data-qsum`):
icon, label, a stacked bar (`qSumBar`, one SVG; ratings green → red by value, yes / no, choices in accent shades by count) and the result
(average, "yes/total", the top option; texts "n answers"). A tap opens the question's results under the row (`P.qsumOpen`); text answers
show repeated answers as chips "Nothing ×2" (`qSumTexts`, trimmed, any case) and the rest as the usual list. **Show questions**
(`data-qgfull`, `P.qgfull`, not saved) switches that questionnaire back to its rows, **Show summary** (`data-qgsum`) back.
Not built (from the mockup): the ✨ AI summary of text answers. Test: `e2e/anonymous.spec.mjs`.

### Acceptance criteria: anonymous
- [x] A1 An owner saves a rating question with `anon: true`; `anon` on a `signup` question is dropped.
- [x] A2 With 3 answers, a guest's and the owner's `GET` have no anonymous values in `form.rows` and a shuffled `form.anon[qid]` with all 3.
- [x] A3 With 2 answers, `form.anon` has nothing for it and `form.anonN[qid]` is 2.
- [x] A4 After an answer exists, saving the question with `anon: false` keeps it anonymous.
- [x] A5 `vis: 'owner'` + anonymous: a guest gets neither values nor rows; the owner gets `form.anon` only.
- [x] A6 A meeting description that includes an anonymous question shows totals, no names; the owner's data export has no other people's anonymous answers.
- [x] A7 Browser: a guest sees the Anonymous chip and note (375 px, German, no sideways scroll); with 2 answers the owner sees the 3-answers notice; with 3 the summary table with averages, "2/3", the top option, text chips "Nothing ×2", and no names anywhere; Show questions and back.
