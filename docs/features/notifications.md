# Push, notifications and device guides

Web Push, notification preferences and digests, device guides, onboarding, nudge, subscribe bar.

- **Push notifications** (0028, Web Push): `push_subs` = one row per browser that turned on chat notifications (endpoint + p256dh / auth keys,
  `lang`; max 10 per account). `POST|DELETE /api/me/push`, `POST /api/me/push/test`. Endpoints must be on a known push host (`PUSH_HOST_RE`,
  the Worker POSTs to them). `postChat` runs `pushChat` in `waitUntil`: every chat member's devices (`CHAT_MEMBERS_SQL` + owner) except the writer
  and people who muted the poll (`chat_reads.muted`, `PUT /api/polls/:id/chat/mute`, `chat.muted` in `GET /api/polls/:id`), at most `PUSH_MAX`
  (30) per message (Free plan limits). Payload `{ kind, title, name, body, url, tag, poll, at }`, encrypted with WebCrypto only (RFC 8291 aes128gcm,
  VAPID RFC 8292); 404/410 deletes the sub. Keys: `VAPID_PUBLIC_KEY` (var) + `VAPID_PRIVATE_KEY` (secret), made by `node scripts/vapid-keys.mjs`;
  without them `GET /api/config` sends `push: null` and the UI is hidden. Page: `public/sw.js` (service worker, the one extra script file: shows the
  notification unless a focused tab is on that poll, tap opens `?p=<id>&chat=1`) and `public/manifest.webmanifest` (poll pages: `/api/manifest?p=`, see page-ux; iPhone: push only from the
  Home Screen app). `pushEnable` / `pushDisable` / `pushResync` (daily), ask bar at the top of the chat (`pushAskHtml`, ✕ = `pushAsk`, 30 days),
  🔔/🔕 mute in the chat header (`chatMuteBtn`), Account → Summary → Notifications (`pushSecDraw`, Send a test). Signing out unsubscribes.
  **Device guides** (`hsOpen('<topic>:<os>')`, dialog `#hsdlg`, classes `hs-*`; `hsDraw` / `hsShow` / `hsClick` can also draw into another element via `HS.host`, with `HS.embed` = no header, as in the guest pitch): topic `home` (Add to Home Screen / install as an app) or `push` (turn on
  notifications); os `ios` / `android` = a drawn phone (`hsPhone`) where a fake finger taps, `chrome` (also Edge / Brave) / `safari` (Mac) = a drawn computer
  (`hsDesk`: browser window, Mac menu bar + Dock or Windows taskbar) where a mouse cursor clicks. Missing parts = `home` and this device (`hsDevice`); the seg
  switches device. Steps in `hsSteps()` (views via `data-v`, targets `data-hst`); `HS.fix` = notifications blocked on this computer → how to allow them again.
  Drawings are made smaller with `--z` on `.hs-stage` (a transform; never `zoom`, Safari enlarges small text under it).
  Autoplays (not with reduced motion), tap the drawing / ‹ › / dots to step. Opened by `data-hsopen` buttons: Show me how next to the notification hints
  (chat ask bar, `ntDevice`, `pushSecDraw`), the account menu (Add to Home Screen on phones `hsCan`, Install app on computers `hsDeskInstall`), a `home` tour
  step and the nudge. Install now when the browser fired `beforeinstallprompt` (`HS.bip`); Turn on now for push on this device.
  **Onboarding** (`onboardNext`, localStorage `nudge.onb`): when an auto-started tour ends (`tourEnd`, `TOUR.auto`) and on the installed app's first start
  (`pushStandalone()`, in `nudgeAuto`), the device guide opens once per topic: phones not running the app → `home`, else `push` (Turn on now = the tap the permission needs).
  **App card in emails** (`src/mail-pitch.js` `appPitch`, "Get more out of when-who", poll language): under the main button of meeting emails
  (`full`: perks + steps per device) and poll invites, round-opened / reminder, question / Remind and assigned to-do emails (`compact`: one line each).
  `sendMail({ pitch })` picks it per recipient with `mailAudience`: no account → Home Screen + Create free account; account without a
  `push_subs` row → Home Screen + Turn on notifications; account with one (or a site without push) → none. HTML goes into `mailBlocks({ pitchSlot: true })`
  (`PITCH_SLOT`), text above the footer (`withPitchText`). Not in sign-in, account, retention or digest emails. Its links (`mailLink` in the
  page's boot, params stripped, no tour on top): `?guide=home|push` opens the device guide, `?account&signup` the sign-up form.
  Tests: `test/mail-pitch.test.js`, `test/meeting-invite.test.js`, `e2e/mail-links.spec.mjs`.
  **Nudge** (`nudgeAuto` from `tourAuto`, `nudgePick` / `nudgeShow`, `#nudge`): signed-in people get a small card now and then suggesting install (first on
  iPhone, push needs it) or turning on notifications, with Show me how. localStorage `nudge`: from the 2nd visit day, at most every 5 days (`NUDGE_GAP`),
  a dismissed topic rests 21 days (`NUDGE_WAIT`), 3 dismissals or Don't show again end it; never while the tour, a dialog or the chat is open.
  **Subscribe** (the Add to your calendar sheet `subSheet`, see [meetings](meetings.md), for everyone): one-tap
  subscribe to the poll's `calendar.ics` feed (`subLinks`: Apple = webcal://, Google = `calendar.google.com/calendar/r?cid=`, Outlook = `outlook.live.com/…/addfromweb`),
  Copy link, and Show me how = topic `cal` of the device guides (`hsOpen('cal[:ios|google|outlook]')`, own `hsCalSteps` / `hsCalPhone` / `hsCalDraw`, classes `hs-calph`).
- **Notifications** (0029 `answer_watch`, 0032 prefs + `poll_events`): what people are told about, per type: `chat` (`'all'|'mentions'|'off'`),
  `answers`, `votes`, `qanswers` (these three only for people who can see the answers), `meetings`, `questions`, `rounds`, each `{ p: push, e: email }`.
  Effective prefs (`ntRow`): the poll's override (`answer_watch.prefs`, set with the 🔔 button in the poll header, dialog `ntOpen`, `PUT /api/polls/:id/notify
  { prefs | null }`) ?? account defaults (`users.notify`, Account → Notifications, `GET|PUT /api/me/notify`) ?? built-in by role (`ntBuiltin`: everyone push
  for chat / meetings / questions / rounds, organisers also answers / votes / question answers; email off). Legacy `answer_watch.email/push` and
  `chat_reads.muted` still count when there is no override; the chat header 🔔/🔕 sets `chat.p`. Audience (`ntAudience`) = accounts connected to the poll
  (chat members, people in it, owner, anyone with settings); guests get none. Events are logged by `notifyEvent` (from answers, votes, question answers,
  `updateInstance` meeting / question / status diffs (`meetingEvents`), `notifyOpened` for later series rounds, `postChat`) into `poll_events` (kept 14 days, `EV_KEEP_DAYS`)
  and pushed right away (`kind` = event, `tag` per type; same person's changed answer / vote / form within 10 min is logged but not pushed).
  The hourly cron's `notifyDigests` emails each person once with the events they want by email, across polls, then marks them `digested`.
  `GET /api/polls/:id` sends `me.notify = { prefs, own, types }`. Push URLs may carry `&tab=meetings|questions`.
  `task_assigned` (type `questions`, in `TAGGED_KINDS`) goes only to the account an organiser gave a to-do to ([todos](todos.md)).
  `bring` (type `meetings`, in `TAGGED_KINDS`, hourly cron `notifyBring` in `src/bring.js`) tells each account what it still has to bring to a
  meeting that starts within 6 hours ([todos](todos.md) → Lists for every meeting).
  Payload extras: `av` (sender's emoji), `icon` (signed picture link `avatarIcon`: `GET /api/users/:uid/avatar?s=` = HMAC from the VAPID secret, `avatarSig`,
  works without a session since notification icons load without cookies), `badge` on chat pushes (`unreadTotals`, the app icon count). `sw.js` tap:
  window on that poll → `openchat` / `opentab`; another window → `client.navigate(url)` (iPhone app), else `go` message; none → `openWindow`.
- **Bell** (0048 `users.bell`, `src/bell.js`, mockup `docs/mockups/notification-bell.html`): a 🔔 in the app bar (signed in, `bellButton`, left of ?)
  with a red count of unread rows (9+). Tap = `#nbdlg`: under the bell on wide screens (transparent backdrop, positioned from the button),
  a bottom sheet with grab bar / swipe on phones (≤ 560 px). Head: Notifications, ✓✓ Mark all read (only when something is unread),
  ⚙ = `?account#notifications`, ✕. All / Unread switch (with count). Rows grouped Today / Earlier, newest first, max 50:
  avatar of who did it + a small kind badge (no actor: an icon tile), the event text (`evText`, the name bold), the newest chat message
  (`quote`), poll · time (`chatWhen`), one action chip (Reply, Add to calendar, Vote, Answer) and a blue dot + tint while unread.
  A row is a link: chat → `?p=&chat=1`, meetings / questions → `&tab=`; tapping marks it read (keepalive POST) and opens it.
  `GET /api/me/bell` → `{ items: [{ id, kind, type, at, poll: { id, title, icon }, who: { name, avatar, avatarImg } | null, text, quote, act, href, unread }], unread }`:
  `poll_events` of the last `EV_KEEP_DAYS` in polls I own, am in (also by email), chat in or have settings for, not hidden, not by me, and
  only types I'd be told about by push or email (`wants(…,'p'|'e')`, so muting a type or chat also hides it here). Same person's answer /
  vote / question answers: newest only. Chat: one row per poll (`c<newest event id>`; "Lena and 2 others wrote in the chat", "… tagged
  you" when I'm @mentioned), quote = newest message from someone else with tags as @Name; read once the chat itself is read (`chat_reads`).
  `POST /api/me/bell { read: [ids] } | { all: true }` saves `users.bell = { t, r }` (all up to t read; ids read one by one, max 200) and
  returns the feed. Text comes in the request's `x-lang`. Page: `BELL`, `bellLoad` at start, when the page comes back to the front and
  every 3 min while it's in front (`BELL_POLL`); the bell rings once when the count goes up (not with reduced motion).
  Not in the bell: invites and reply-by dates (those are in the Inbox To do). The app icon badge is unchanged (chat + to-dos).
  Tests: `test/bell.test.js`.

## Acceptance (bell)
- [x] Signed-in pages show the bell; guests don't. Count = unread rows; mark one / all read persists across devices.
- [x] Only other people's events, only types I'd be notified about, not in hidden polls; German text with `x-lang: de`.
- [x] Chat rows quote the newest message, show "tagged you" for mentions, and turn read when the chat is read.
- [x] Popover on desktop, bottom sheet at 375 px; German fits.

