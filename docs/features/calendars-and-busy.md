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
`docs/mockups/busy-day-draw.html` (hours drawn in the popup).
Page only: nothing is stored or sent. In My answer, the **eye** (Check days, German "Ansehen", `lookBtn`) sits last in the colour bar as one more tool; tapping a day
then shows what is on that day. Undo / redo / clear sit in the Your days header, so the colour bar fits one row at 360 px.
State: `P.look` (on), `P.lday` (the one picked day), both forgotten on reload (`lookOff`). Code: `lookRows`, `lookFree`, `lookPanel`, `lookPlace`, `lookPick`, `wireLook`;
the hour strip: `lookDraw`, `lookCells`, `lookRuns`, `lookHour`, `wireLookStrip`.
- The eye shows when there is something to look up: own auto calendars, Other polls on, or someone shares busy hours (`lookCan`). Turning it on also switches Busy on.
- While on, a tap on a day (Hours view: the day's name or any of its hours) picks it; another day switches, the same day closes. The answer never changes by this.
- The popup (`.dpanel.look`: beside the day on desktop, bottom sheet on phones), top to bottom: day and free hours (undo, ✕) · one row per event
  (phones: about three, then it scrolls) · Your answer.
- Colours and icons: calendar events in the calendar's colour and icon (`CALS`), other polls with their icon in the colour of my answer there (available / if needed), meetings in blue,
  others dashed with only their name. `GET /api/me/poll-busy` sends `ifn` (the "if needed" hours) next to `hours` for this.
- The Busy ▾ picks apply. Loading and failed calendars are said, never shown as free.
- Your answer, polls with hours: a colour (`P.brush`, the same one as in the colour bar), then the **hour strip**: a tap sets one hour (again clears it), a drag fills, dragging back
  shrinks. The events' bars sit right above it on the same time axis; my busy hours are hatched but can be marked. **Free time** gives all my free hours the colour (off while calendars
  load or fail: unknown isn't free), **Whole day** all hours. Arrow keys + Enter work too. A drag never moves the sheet (`.lk-t` in the swipe code's skip list).
- Your answer, polls for whole days only (`answerMode: 'days'`): the day bar on top and four labelled buttons, the current one filled.
- ✕, Escape or a swipe down closes the popup. Picking a colour in the colour bar, the tap / range switch or Results turns the eye off.
- Weekly polls list the events that make the weekday count as busy (`busyHit`).
Tests: `e2e/check-days.spec.mjs`.
