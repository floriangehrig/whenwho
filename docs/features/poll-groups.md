# Poll groups

Named sets of polls with live calendar feeds, plus one feed for all my polls. Feed code: `src/feeds.js` (helpers via `FEED_HELPERS`).

- **Poll groups** (0042 `poll_folders`; "folders" in code because `poll_groups` already links contact groups to polls; UI: Poll groups):
  per account named sets of polls (`name`, `icon` emoji, `polls` JSON ids, a poll may be in several; max 20 groups, 100 polls), each with a
  secret live calendar link `GET /api/feeds/<feed_token>.ics` (`feedRoute` in `src/feeds.js`, no session, routed before the session lookup; bad tokens throttled
  as `login_attempts` kind `feed`). The feed = confirmed meetings the group's owner is in (`inMeeting`, the same rule `myMeetingOccs` / Upcoming
  use: owner all, others meetings for everyone or listing their answer) across the group's polls they can still open (`accessiblePolls`),
  repeats as RRULE, SUMMARY "Meeting · Poll" (`buildIcsMulti`; `buildIcs` is its one-poll case), meetings ended over a year ago left out,
  answer texts for at most 15 rounds (`feedIcs`). A second **busy-only** link `/api/feeds/b.<group id>.<sig>.ics` (sig = `busySig`, a hash of `feed_token`, so it can't be
  turned into the full link; nothing stored; reset ends both) sends only the time blocks (SUMMARY Busy / Belegt, calendar name "Busy · when-who": no group name, place, notes, people, link); `busyFeed` next to `feed`. `GET|POST /api/me/poll-groups`, `PATCH|DELETE /api/me/poll-groups/:id`, `POST .../:id/reset` (new token,
  old link dead); `feed` is a path, the page adds its origin. Page: Account → **Poll groups** card (`renderFolderCard`, `#fdcard`, Subscribe ▾
  via `subLinksFor`), editor `fdOpen` (`#fddlg`, picker key `fd`), overview poll card ⋯ → Add to poll group… (`fdSheet`, `#fdsdlg`), state `FD`.
- **All polls** (0045): one link for everything, `users.feed_token` (made on first `GET /api/me/feed`) → `/api/feeds/a.<token>.ics`, busy twin
  `/api/feeds/ab.<sig>.ics` (`users.feed_busy_token` = `busySig(feed_token)`, stored so it can be looked up without the user id). Polls = every
  poll I own or am in, not hidden from the overview (`poll_hidden`), newest first, at most 100. `GET /api/me/feed` → `{ feed, busyFeed, opts }`,
  `PATCH /api/me/feed { opts }`, `POST /api/me/feed/reset` (new token, both old links dead). Tokens stay out of the export (`SECRET_COL`).
- **Options** (0045 `feed_opts` on `users` and `poll_folders`, JSON `{ m, d, v }`, `''` = meetings only): `m` confirmed meetings, `d` reply-by
  dates (all-day, free, "⏰ Reply by · Poll", UID `dl-<iid>`; open rounds where I'm the owner or haven't answered, as on Upcoming), `v` proposed
  times in open rounds (`meetingToIcs(..., { vote: true })`: "🗳 Vote: … · Poll", `STATUS:TENTATIVE`, free). Saved per feed (`feedOptsInput`, at
  least one on), so subscribed calendars follow. Busy links ignore them: always meeting blocks only. Groups: `PATCH /api/me/poll-groups/:id { opts }`.
- **Page:** one Subscribe ▾ menu for every feed, `feedMenu(key)` / `feedMenuBody` (key `all` or a group id; state `FEED`, loaded when first
  opened): Events · Busy only (localStorage `subbusy:<key>`, picks the link), Apple / Google / Outlook / Copy link / Show me how, Include ticks
  (`data-fopt`, saved at once), New calendar link for `all` (groups keep it in their ⋯). Shown in the Calendar tab bar (`cv_bar`, kept open
  across redraws), the Next up card head and as the **All polls** row on top of the Poll groups card (`fdAllRow`).
