# Calendars and busy hours

Linked calendars, shared busy hours and busy hours from other polls.

- `user_calendars` / `calendar_accounts` (0009): an account's calendars. Each is an iCal link (`url`, secret, never sent to the page)
  or a calendar inside a Google / Outlook account signed in with OAuth (`calendar_accounts`, tokens AES-GCM encrypted with `CAL_TOKEN_KEY`).
  `auto` = grey out the owner's busy hours on polls they answer (fetched via `GET /api/me/calendars/:id/busy`; event titles are never stored).
  `users.ical_url` is legacy (copied into `user_calendars`). `oauth_states` holds sign-ins in progress.
- `shared_busy` / `participants.share_busy` (0020): opt-in per person per poll to show the poll's people when they're busy.
  The sharer's page works out their busy hours (picked auto calendars) for the round's dates and uploads only `{ "YYYY-MM-DD": [h] }`
  via `PUT /api/polls/:id/instances/:iid/busy` `{ share, hours }` (when changed, or every 6 h; off deletes all their rows).
  `GET /api/polls/:id` sends `busy: [{ pid, name, hours, updatedAt }]` (same visibility as answers, caller left out) and `me.shareBusy`.
  The Busy ▾ in My answer has two sections: **Own** (my auto calendars + the Share switch) and **Others** (people who share; All / None /
  one by one, picks in localStorage `busyPplOff:<poll>`, `"*"` = None so later sharers stay hidden too); their hours
  show with accent stripes the other way (`obusy` / `.obm`).
  A third section **Other polls** (signed in; on / off is the account setting `users.busy_polls` (0038, default off, `busyPolls` in `GET|PATCH /api/me`,
  also a switch in Account → Calendars, `setBusyPolls`); polls left out in localStorage `busyPollOff`, kinds **My answers** / **Meetings** left out in
  `busyPollKinds`, tuple field 5 = `'answer'|'meeting'`) greys out my own
  busy hours from my other polls: `GET /api/me/poll-busy?from&to&skip` (`pollBusy`, read only) = confirmed meetings I'm in (any round,
  repeats expanded) + hours I marked y / i in open rounds (not weekly polls). The page turns them into busy tuples (`PBUSY`, `loadPollBusy`,
  merged with calendars by `busyAll`); never shared with the poll (`busyHoursMap` stays calendars only). The Others ▾ (`hdd`) shows from 1 other.

## Check days (what blocks a day)
Mockups: `docs/mockups/busy-day-details.html` (first version), `docs/mockups/busy-day-popup.html` (compact version, 2026-12-28: the eye from A, the rows from B),
`docs/mockups/busy-day-draw.html` (hours drawn in the popup), `docs/mockups/busy-day-views.html` (hour view + same time in another poll; option A was built), `docs/mockups/overlaps-batch.html` (all overlaps at once).
Page only: nothing is stored or sent. In My answer, the **eye** (Check days, German "Ansehen", `lookBtn`) comes first in the colour bar, icon only, with a separator after it; tapping a day
then shows what is on that day. Undo / redo / clear sit in the Your days header, so the colour bar fits one row at 360 px.
State: `P.look` (on), `P.lday` (the one picked day), both forgotten on reload (`lookOff`). Code: `lookRows`, `lookFree`, `lookPanel`, `lookPlace`, `lookPick`, `wireLook`;
the hour strip: `lookDraw`, `lookCells`, `lookRuns`, `lookHour`, `wireLookStrip`.
- The eye shows when there is something to look up: own auto calendars, Other polls on, or someone shares busy hours (`lookCan`). Turning it on also switches Busy on.
- While on, a tap on a day (Hours view: the day's name or any of its hours) picks it; another day switches, the same day closes. The answer never changes by this.
- The popup (`.dpanel.look`: beside the day on desktop, bottom sheet on phones), top to bottom: day and free hours (undo, ✕) · one row per event
  (phones: about three, then it scrolls) · Your answer.
- **Compact / hour view:** the button left of undo (`data-lookview`) swaps them, remembered per device (localStorage `lookView`: `hours` / `compact`). The hour view (`lookHours`) shows the day
  like a calendar, from the first event to the last (at least the poll's hours): all-day events on top, overlapping ones side by side, and the same strip standing upright (`.lk-t.v`) as the
  "Your answer" column. It opens at the poll's first hour and keeps its scroll position (`P.lkS`); dragging to its edge scrolls on. Polls for whole days show the calendar part only.
- On desktop a popup taller than the calendar pushes Send down (`lookPlace`); on phones the taller sheet (`.big`) scrolls inside, and the picked day stays in view (`lookSeen`).
- Colours and icons: calendar events in the calendar's colour and icon (`CALS`), other polls with their icon in the colour of my answer there (available / if needed), meetings in blue,
  others dashed with only their name. `GET /api/me/poll-busy` sends `iid`, `ifn` (the "if needed" hours) and `days` (whole days only) next to `hours` for this.
- The Busy ▾ picks apply. Loading and failed calendars are said, never shown as free.
- Your answer, polls with hours: a colour (`P.brush`, the same one as in the colour bar), then the **hour strip**: a tap sets one hour (again clears it), a drag fills, dragging back
  shrinks. The events' bars sit right above it on the same time axis; my busy hours are hatched but can be marked. **Free time** gives all my free hours the colour (off while calendars
  load or fail: unknown isn't free), **Whole day** all hours. Arrow keys + Enter work too. A drag never moves the sheet (`.lk-t` in the swipe code's skip list).
- Your answer, polls for whole days only (`answerMode: 'days'`): the day bar on top and four labelled buttons, the current one filled.
- ✕, Escape or a swipe down closes the popup. Picking a colour in the colour bar, the tap / range switch or Results turns the eye off.
- Weekly polls list the events that make the weekday count as busy (`busyHit`).

### Same time in another poll
Hours I mark available / if needed here that I also gave another open poll: an amber box under Your answer (`lookOver`) shows my answer there, with Maybe and No next to it.
- **All days at once:** a line under the calendar (`ovLine`, in Days and Hours, also without the eye) counts the days that are in other polls too, or how many will change. **Review** opens `#ovdlg`
  (`ovDlg`, `ovDraw`): Keep / Maybe / No for all polls (from 2 polls), one poll, or single days when a poll is folded out; mixed = none lit. One tap = one undo step; undo in the list stops at what was chosen in it.
- Needs Busy ▾ → Other polls (and its My answers kind), also while busy times are hidden; past days are left out; polls left out there don't ask. Not in weekly polls. Meetings can't be changed this way.
- State: `P.ovc` = `{"<round id>|<date>": 'm'|'x'}`, part of undo and of the unsent marks kept over a sign-in. A choice covers the hours marked in both polls (`ovItems`, `ovHours`), so clearing them here
  takes it back. An other poll for whole days changes its whole day. The popup, the hatching and "Still free" already show the result (`pbList`; maybe there = free here).
- Send saves my answer here first, then `PATCH /api/me/poll-busy { changes: [{ poll, iid, date, hours, to: 'm'|'x' }] }` (`src/overlap.js`) → `{ done, failed: [{ poll, title, error }] }`. Only my own answers in open
  rounds, and only hours that are available / if needed (it never adds availability); Quick fill's top layer and the ongoing polls' earlier versions follow, and the poll gets the usual "answer changed" event.
  The page sends three rounds per request (`ovSend`): the free plan caps database queries per request. A poll that fails stays unsent, so Send tries it again. After sending, undo here no longer reaches the other poll (`ovForget`).
Tests: `e2e/check-days.spec.mjs`, `test/overlap.test.js`.
