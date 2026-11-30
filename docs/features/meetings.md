# Meetings planner

Answers in a meeting, place search, Quick Suggest and Suggest with AI.

- **Sections** (mockup option B, 2026-11-30; `pSec` = `hsCard` with a fold state per poll): one per vote (`.vsec`, `votePanel`), **Scheduled** (`#ms_sched`,
  Email all in its header) and **In your calendar** (`#ms_cal`, `subBar`: subscribe buttons, download / share all; folded by default). State `msec:<poll>`
  `{ key: open }`; `#mtools` beside Meetings | Plan new holds Select and fold / open all (`secAllBtn`). `secShow(el)` opens what hides an element.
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
- **Meeting row** (`card()` in `renderMeetings`): the open row ends with Email invite and the icons chat · ✎ · ⋯ (email invite, share, .ics, delete) for organisers. A long
  description (+ this date only) is clamped with **Show more** (`mNotes`, `P.mmore`); **From the answers · live** folds under its own header
  (key `<meeting>:ans` in `mqf:<poll>`); questions fold under **Questions · n** (questions.md). One ✎ opens the **meeting editor** in the card
  (`descEditor`, `P.mdesc`), tabs (`P.mtab`, switched in place so typed text stays): **Details** (place, description, this date only; ＋ Add place
  opens it; below them **From the answers** folds open, `#minc`, `P.mincOpen`) · **Questions** (`qMeetManage`). Save / Cancel save Details and
  From the answers; hidden while a question is edited.
- **Multi-edit** (Select icon `data-mselect`, `P.msel` picked ids, `P.mbatch` pending edit; organisers): `batchPanel` sets title, location and
  description or moves the picked meetings / vote options; `batchApply` feeds both the live preview on the cards and Update (`runBatch`).
  Fields nobody typed in change nothing; an emptied title falls back to the poll's title. Compact cards show the title only while it is being changed.
- **Answers in a meeting** (meeting field `inc`, no table): the meeting editor's From the answers and
  Plan new → Details' (`#dm_inc`, `P.dmeta.inc`, set on every new meeting) **From the answers** (`incPicker(inc, mid)` / `incRead(box)`) picks
  `{ who, comments, qs: [{ id, each }], noLink }` (who's coming at its time, answer comments, questions as Summary | Per person; `noLink` leaves
  the 🔗 poll link out of the .ics / email text description and the copied invite text, it is in by default). The picker folds into sections
  (`.inc-sec`, open ones kept in `P.incSec`): Links · People · This meeting · Whole round, each with a count of what is ticked; the header count
  (`incCount`) counts answer parts only, not the link. The Worker only reads answers when `hasAnswers(inc)`.
  It offers only questions that belong there (`incQs`): this meeting's own (grouped "This meeting") and whole-round ones (`link.to === 'poll'`),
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
  `tellBar` shows its own); calendar icons and ⓘ sit in the In your calendar section. A meeting still to come and not emailed yet has a labelled,
  quiet (ghost, muted like the icons) **Email invite** in its open row (`sendNew` in `.mcd-a`); once emailed (`sentAt`) it moves to ⋯ as "Email invite again".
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
