# Meetings planner

Answers in a meeting, place search, Quick Suggest and Suggest with AI.

- **Sections** (mockup option B, 2026-11-30; `pSec` = `hsCard` with a fold state per poll): one per vote (`.vsec`, `votePanel`), **Scheduled** (`#ms_sched`,
  with Email all in its header. State `msec:<poll>`
  `{ key: open }`; `#mtools` beside Meetings | Plan new holds the Add to your calendar icon (`calBtn`), fold / open all (`secAllBtn`) and Select (last, so it keeps its place in select mode); the icon legend ⓘ sits under the scheduled meetings (`.mleg-f`). `secShow(el)` opens what hides an element.
  Meetings are rows (`.mcd`: date tile, title, weekday + time, place, "n open" = `qMeetTodo`); one is open at a time (`mOpenId`: the last pick,
  `mop:<poll>`, '' = none, else the next meeting `mFocusId`, whose tile is blue); `mShow(id)` opens one from elsewhere. On phones a vote row's chat / ask / confirm / remove are in its ⋯.
  Select mode keeps the old cards, with the same section tiles, date tiles and `#mtools` buttons (Select pressed, Compact instead of fold / open all).
  The calendar section's subscribe / download / share icons (`.mcal`) are the same `.btn.ib2` buttons. Test: `e2e/poll-sections.spec.mjs`.
- **Top place of a vote** (organisers; `topPlaces` / `topPlaceBox`, `[data-vplc]`, kept live by `qMeetRefresh`): under a date vote's options and in the
  "Meeting set" bar, one row per leading place of the place questions (`q.place`, choice types, not per date) with **Use as place**, which sets it as the
  location of the meetings it belongs to. A meeting's own place questions count; only without any do whole-round ones. Ties give a row each;
  no votes = no row; a meeting that already has a leading place is left out. Nothing is set without the tap. Test: `e2e/vote-place.spec.mjs`.
- **Plan new views** (polls with hours; `data-pview`): Free days · Weeks (hour grid, `planPages`, `P.pavail`) · **Month** (`planMonth()`, `P.pmon`,
  localStorage `pmon`; not for weekly polls). Month is the Results calendar (`planCal`, also what polls by days show): a tap opens Results' day panel
  (`dayPanel` / `wireDayPanel`, `P.ovDay`), where you drag over the bars and **Add** a draft (no drag = the best hours); the panel lists the day's
  drafts with ✕ each. Dragging across days adds one meeting per day; One range taps work as on the day names. Adding keeps the month in view.
  Test: `e2e/plan-month.spec.mjs`.
- **Meeting row** (`card()` in `renderMeetings`; design: mockup option B, 2026-12-01): the open row has two tabs, **Details** (place, who,
  description, From the answers · live) and **Questions** (`qMeetBlock`; count = still to answer in amber, else all; no lists), plus **Bring** (lists that
  come with the meeting, reading only: [todos](todos.md) → Lists for every meeting), the same while reading and editing
  (`mTabs` / `mTab`, `data-mtabb`, switched in place so typed text stays). The picked tab is kept per meeting while the page is open (`P.mtabOf`);
  untouched it is Questions when you still have some to answer. No Questions tab when there is nothing in it and you can't ask. In Questions only the
  first unanswered one starts open (`mqFirst`, `P.mqfirst`, picked again after sending). With before / after questions it groups them under Right away /
  Warm-up / Afterglow, the ones not open yet greyed (questions.md). A long description is clamped with **Show more** (`mNotes`,
  `P.mmore`). Icons chat · Email invite · ✎ · ⋯ (email again, share, .ics, delete) sit below, on wide screens in the row's header line.
  ✎ (`data-mdesc`, `mEditOpen`, `P.mdesc`) edits the tab you are on (`descEditor`): Details = place, description, ＋ Text just for this date
  (`P.mxOpen`) and the row **In the invite** (`incOpen`, dialog `#incdlg`; Apply keeps the pick in `P.mincD` until Save) · Questions = `qMeetManage`
  with **Done** (saves Details too if they changed). Tapping a question there (or Ask / ✎ in a vote row) opens it in a sheet, `#qedlg` (`qeSheet`, open
  while `P.qedit.inMeet` is set): ✕, Esc and swipe ask before dropping changes (`qeClose`, `P.qedit0`), the toast moves into it. In it (`.qedit.inm`) note,
  applies to, who and the switches fold into **Settings** with a one-line summary (`qeSum`, `P.qemore`).
- **Multi-edit** (Select icon `data-mselect`, `P.msel` picked ids, `P.mbatch` pending edit; organisers): `batchPanel` sets title, location and
  description or moves the picked meetings / vote options; `batchApply` feeds both the live preview on the cards and Update (`runBatch`).
  Fields nobody typed in change nothing; an emptied title falls back to the poll's title. Compact cards show the title only while it is being changed.
- **Answers in a meeting** (meeting field `inc`, no table): the meeting editor's **In the invite** and
  Plan new → Details' one (`#dm_inc`, `P.dmeta.inc`, set on every new meeting) (`incPicker(inc, mid)` / `incRead(box)`) pick
  `{ who, comments, qs: [{ id, each }], noLink }` (who's coming at its time, answer comments, questions as Summary | Per person; `noLink` leaves
  the 🔗 poll link out of the .ics / email text description and the copied invite text, it is in by default). One list of switches: general parts, then
  answers to this meeting's questions; general (whole-round) questions fold at the end (`.inc-sec`, `P.incGen`, open when one is picked).
  `incSum` = the pick in one line; `incCount` counts answer parts only, not the link. The Worker only reads answers when `hasAnswers(inc)`.
  It offers only questions that belong there (`incQs`): this meeting's own and whole-round ones (`link.to === 'poll'`),
  not other meetings' or after-meeting ones; Plan new only whole-round ones.
  The Worker renders it live (`meetingAnswerText`, data from `answerData`, `meetingAnswerTexts` for several rounds) into the .ics DESCRIPTION,
  the invite / Email all emails and `answersText` on meetings in `GET /api/polls/:id` (card block, `descOf` for copy/share, MCP `from_answers`).
  Shown to everyone who gets the meeting, even when answers are hidden (the editor warns).
- **Invitation emails** (`POST …/meetings/:mid/send` → `sendInvite` / `meetingInviteMail`, `POST /api/polls/:id/meetings/send` →
  `sendAllMeetings`; text parts in `src/meeting-mail.js`): the meeting's open questions (`meetingQuestions`: linked to it, or asked
  before each meeting; not closed) as a call to action (`questionCta`: up to 5 labels, "(required)", "… and N more"), whose
  **Answer the questions** button (`?p=<id>&tab=meetings`) replaces Open poll. Below it `sendMail` (`pitch: 'full'`) adds the app card
  (notifications.md → App card). An .ics can't go through
  Resend's batch API: one group (by card; the organiser's if they're a recipient, else the biggest) goes as BCC with the organiser in To (their one
  copy), everyone else gets a message each. More than `MAIL_SINGLES` (20) of those: one BCC to all, without the card. `sendInvite` mails account
  holders at their account's address (not if the answer's address was removed); `sendEmail` retries Resend's per-second limit.
  The page's copy / share texts (`inviteText`, `allInviteText`) add the questions (`meetQsText`) and the app card as plain lines (`appTipText`).
  On the page (managers, email on): **Email all** (`data-mailall`, `.mmailb`) is a filled pill in the Scheduled header (plain while the "Meeting set" bar
  `tellBar` shows its own). A meeting still to come and not emailed yet has an
  **Email invite** icon beside chat and ✎ (`sendNew`; it asks before sending); once emailed (`sentAt`) it moves to ⋯ as "Email invite again".
- **Add to your calendar** (mockup docs/mockups/meeting-calendar.html, 2026-12-02, mix of A and B; the icon went to `#mtools` because the Scheduled header has no room at 360 px; for everyone): one sheet (`#csdlg`, `subSheet`, row list `.csr`):
  Apple Calendar / Google Calendar / Outlook (subscribe to the feed, `data-cssub`; the guessed device first, `hsCalDevice`), Copy link, then under
  "Once, without updates" the .ics file of all meetings and share / copy as text, and Show me how. Opened from the calendar icon in `#mtools`
  (`data-subopen`, also with no meetings yet) and from a banner above the scheduled meetings (`calBanner`, `#calbar`; hidden while the "Meeting set" bar shows). The banner goes away for good once you subscribe or copy the link from the sheet, or close it (✕): localStorage `calhint:<poll>`.
- **Place search** (location fields of meetings): the page asks `GET /api/places?q=&lang=`, which forwards the text to Photon
  (photon.komoot.io, OpenStreetMap) and caches the trimmed answer for a day. It runs before the session lookup (one call per keystroke).
  Server-side first (direct browser requests get blocked on phones: content blockers, shared mobile IPs); when `/api/places`
  fails (Photon refuses the Worker from some Cloudflare locations, e.g. a phone on a VPN served in Helsinki) the page asks Photon directly.
- **Quick Suggest** (⚡ in the Meetings planner): settings `sugopt` in localStorage. Days are picked **By weekday** or as
  **Pick dates** (chips for the round's dates, `sugMode()` / `P.sugDates`, in memory per poll, part of the planner undo; Suggest with AI fills them).
  Off by default, **Options** (`step`, hours apart) turns it
  from "best time per day" into every start time in the picked hours (e.g. 2 h meetings every hour, overlapping) as separate drafts,
  capped by How many and the 100-meeting limit, with Let people vote switched on so they're proposed for a vote.
- **Suggest with AI** (✨ in the Meetings planner, organiser only): `POST /api/polls/:id/instances/:iid/suggest-text` `{ text, people }`
  After a result, **Change it** ("not on Mondays") sends Quick Suggest's current settings as `draft` (`suggestDraft` in the Worker); Undo steps back one result at a time.
  turns "2 evening meetings a week, not Fridays" into the planner's Suggest settings (`{ s, wd, hs, he, dates }`); the page runs the
  normal Suggest with them (Undo restores settings and drafts). Only the text and the number of selected people are sent, no answers.
  Shares the `AI_PER_DAY` cap with Fill with AI.
