# Overview (home page)

The home page's parts: Your polls (Polls tab), Next up (was Upcoming), the calendar (Calendar tab) and the To do card. The tabs, spotlight and Chats card are in [home-tabs](home-tabs.md).

- **Overview** (home page, signed in): three collapsible sections (`hsCard`, classes `hsc-*`: icon tile, title, ⓘ, count, chevron; tap the header to fold,
  a folded one shows `.hsc-sum`; folded keys in localStorage `hsec`; the double-arrow button next to New poll (`#sec_all`) folds / opens all): To do, Upcoming, **Your polls**.
  Your polls = `ME.polls` (badge Mine) + `ME.answered` (badge Invited, or the role tag) in one list (`#hp_polls`): open ones first, closed ones in a Closed group
  (folded by default, `hpcs`), each paging after `HOME_PAGE`. Toolbar (`homeTools`): title search, sort, and a filter button opening a popup (`hfHtml`, `#hf_wrap`,
  classes `hf-*`; bottom sheet on phones): Whose / Status / Kind / Poll groups (`FD.list`) chips with live counts (any within a section, all across sections) and
  switches Something to do for me (`tdOf`), Unread, Reply by this week, Show hidden polls. State `HF` in localStorage `hpf` (search not kept); active filters show as
  chips under the search. A ⋯ menu per card (Copy share link, Hide from overview; on your own polls Delete poll, in red; invited ones Leave poll).
  Hidden polls are per account in `poll_hidden` (0034), set by `PUT /api/me/polls/:id/hidden { hidden }`; `GET /api/me/polls` marks them `hidden: true`.
  **Leave poll** (⋯ on Polls you answered cards, and the poll's 🔔 dialog when `me.participantId` and not the owner, `leavePollAsk`): `POST /api/me/polls/:id/leave { answers }`
  (`leavePoll`) removes the account's rows (and guest rows with its address) via `removeParticipantStmts`, its chat read / hidden marks, and stores an all-off
  `answer_watch` override marked `left: 1` (chat writers stay in the audience otherwise); `newParticipant` drops that override when the account is added again.
  **Next up** card (Inbox tab; `upcomingCard` / `upLoad` / `upBody`, state `UP`; shows meetings and proposals only via `upItems()`, reply-by dates stay in the data for To do's `tdCloses` and the calendar): `GET /api/me/upcoming?from&to` (≤ 60 days, `upcoming`, read only) = meetings I'm in
  (same rule and repeat expansion as `pollBusy`, shared `myMeetingOccs`), proposals in open rounds (`voted` from `responses.votes`) and reply-by dates of open
  rounds (owner: Replies close; others only while unanswered), polls hidden from the overview left out. 14-day strip (tap a day = only that day) + agenda by day.
  Wide screens get a List / Calendar toggle (`upViewSeg`, localStorage `upv`): Calendar = the 14 days as a 7-column grid (`upGridHtml`); a day's header or +N more opens List on that day. Phones always get the list.
  **Calendar** (the home page's Calendar tab `#calvtab`, drawn by `calTabOpen`; `calvOpen(day)` / `data-calvopen` switch to it; the `#calvdlg` dialog is the fallback off the home page; `cvOn()` = drawn somewhere; classes `cv-*`, state `CALV`): Month · Week · List of everything with a date
  (`cvLoad` → `cvFetch` / `cvGet`, per visible range, cached 5 min in `CALV.cache`; after drawing, `cvPrefetch` loads the ranges before and after in the
  background, so ← / → / swipe steps draw at once): `/api/me/upcoming` (≤ 600 items), `/api/me/todo` (on the meeting day / reply-by date; range-free, fetched once per
  5 min, `CALV.todo`), `/api/me/poll-busy` (my free hours, kind `answer`) and every linked calendar (`calendarEvents`, read in the browser, never stored; an
  iCal link's whole feed is kept in page memory for 5 min, `ICS_TXT`, and parsed per range; Google / Outlook are asked per range). `cvLoad(true)` (force) drops all three caches. Colour = source (`cvColor`: poll =
  palette by id or picked per device in localStorage `calpc`; calendar = `user_calendars.color_pick` (0041) ?? provider `color`), icon = kind
  (`CV_KICON`) or the calendar's `icon` (0041). Filter panel (`cvSideHtml`, localStorage `calvf` `{ off, kinds }`) and the Account → Calendars rows
  share `cvStyleDd` (palette + emoji → `PATCH /api/me/calendars/:id { color, icon }`). The filter's Polls bundle polls by poll group (`FD.list`, loaded by `cvLoad`): group header = one checkbox for all its polls (indeterminate when mixed), fold state in localStorage `calgs`; ungrouped under Other polls. **Colour by group** (`calgm`) = a poll takes its first group's colour (`calgc`, `cvGroupOf`). Look: all-day entries are tinted bars, timed ones plain (icon + start time, dropped in narrow cells) until hovered; proposals dashed; Week / 3 days blocks tinted by colour with half-hour lines, today's date in a filled circle and a red now line; List = sticky day headers and one card per entry with a tinted kind tag. Narrow screens (≤ 900 px): the filter is a bottom sheet over the calendar (`#cv_scrim` closes it). Phones (≤ 560 px, `CV_PHONE`): month cells show dots and the picked day (`CALV.sel` via `cvSelDay`, else today / the 1st; Today resets it) is listed under the month (`.cv-ag`); narrow screens add a **3 days** view (`day3`, `cvV()` shows it as Week when wide) and swipe left / right = next / previous (on a day's list: next day).
  WhatsApp-style chat line on each card (`pcChat`, `.pc-chat`): `GET /api/me/polls` sends `last = { name, avatar, avatarImg, body (plain, `chatPlain`), at, mine }`
  (newest message per poll, one window query in `myPolls`) next to `unread`; bold + green count while unread, tap = `?p=<id>&chat=1`, time via `chatWhen`.
  Sort **Latest message** (`chat`, default; unread first).
  **To do** card (Inbox tab; `todoCard` / `tdLoad` / `tdBody`, state `TD`, `ME.todo`; rows show an action label `tdAct` and the due date as a chip; plus `tdCloses()` rows "Replies close on your poll" → `?p=<id>&remind=1`, which opens `remindOpen()` for managers): `GET /api/me/todo` (`myTodo`, read only) = per poll I'm in
  or own (not hidden; in polls I organise, owner or admin / editor role, only `questions` / `after` meant for me) what's open for me: `avail` (no answer this round), `questions` (`n`, `req`), `vote` (vote groups without my vote),
  `after` (newest open after-meeting date, also from the round before). The card is a checklist, one row per task (`tdRow`), grouped by when it's due (`tdGroup`: today / tomorrow, next 7 days, later, after meetings); finished tasks are worked out on the device only (localStorage `tdlog` per account address, `tdLogUpdate`: open at the last load and gone now, not expired or hidden), today's stay ticked under Done today and the header shows N of M done this week (a small bar + text on its own line under the title, `hsCard`'s `sub` slot, so it never squeezes the "N open" pill on phones). Questions use `pendingQuestions` (Worker: may answer, open, empty), the
  same rule as the page's `todoList` (whose `req` item now counts every unanswered question, required ones named). One row per poll with a chip
  per item → `?p=<id>&todo=<kind>`, which runs that To do item once the poll is drawn (`TODO_GO`, `todoGoCheck` → `todoDo`). Poll cards
  in Polls you answered get a To do chip (`pcTodo`). The app icon badge: see home-tabs.md.
