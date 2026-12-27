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
Mockup: `docs/mockups/busy-day-details.html` (option B, 2026-12-27). Page only: nothing is stored or sent. In My answer, **Check days** (German "Ansehen", `lookBtn`,
in the Your days header) lets people select days and see the events on them; before, event names were only in a mouse tooltip.
State: `P.look` (on), `P.lsel` (selected days), both forgotten on reload (`lookOff`). Code: `lookRows`, `lookDay`, `lookPanel`, `lookDraw`, `wireLook`.
- The button shows when there is something to look up: own auto calendars, Other polls on, or someone shares busy hours (`lookCan`). Turning it on also switches Busy on.
- While on, a tap or drag on days (Hours view: the day's name or any of its hours) selects or deselects them. The answer never changes by this.
- The panel (`.dpanel.look`: card under the calendar, bottom sheet on phones) lists per day: time, title, calendar or poll name; others only as "busy" with hours;
  then the poll hours still free, and the day's current answer. The Busy ▾ picks apply. Loading and failed calendars are said, never shown as free.
- The four dots mark all selected days at once (Undo works). ✕, Escape or a swipe down clears the selection. Picking a colour, the tap / range switch or Results turns it off.
- Weekly polls list the events that make the weekday count as busy (`busyHit`).
Tests: `e2e/check-days.spec.mjs`.
