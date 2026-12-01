# Home tabs (Inbox · Polls · Calendar)

The signed-in home page opens on what needs you (to-dos, chats, next meetings); polls and the calendar get a tab each.

## Purpose
People open when-who to answer something or catch up on a chat. The old overview put polls first and pushed those down the page.

## Behaviour
- **Phones:** the greeting drops the avatar and gets smaller, To do titles wrap to two lines, the Cards / List switch is hidden, and the Polls
  toolbar puts search on its own row with the icon buttons (sort, filter) in one row below; the sort menu opens to the right.
- **Band:** greeting (`Good morning, {name}` by time of day) + one line ("N things need you today, M chats have news"), New poll, and the
  tab switch under the greeting: **Inbox** (badge = open to-dos + unread chats, green), **Polls** (badge = polls not hidden), **Calendar**
  (badge = meetings today, only when > 0). Address per tab: `/` = Inbox, `/?view=polls`, `/?view=calendar`; switching uses `history.pushState`,
  so Back / Forward move between tabs. Phones: the switch fills the width, only Inbox keeps its badge. Up to 400 px wide, Next up drops its Calendar
  button (the Calendar tab is right above); up to 350 px, the Inbox cards also drop their icon tile.
- **Inbox**, top to bottom:
  - **Spotlight:** the most urgent to-do: the first `ME.todo` item due today / tomorrow (`tdGroup` `soon`). It shows what to do, the poll and
    when replies close, with **Answer now** (same link as its To do row) and **Remind me later** (hides that item from the spotlight
    on this device for 4 hours). There's no spotlight when nothing is due today or tomorrow.
  - **Next up** (the Upcoming card renamed, collapsible `hsCard` key `up`): same 14-day strip, list / grid and Calendar button as before, but
    **meetings and proposals only**. Reply-by dates are left out here (they stay in the Calendar tab).
  - **To do** (collapsible, key `todo`): as before, plus each row shows its action (Answer / Vote / Rate) and its due date as a chip in the second line.
    New rows **Replies close on your poll** for open polls I own whose reply-by date is in the next 14 days (from `ME.upcoming` items `kind: deadline, own`):
    poll · answers so far, action **Remind**, linking to `?p=<id>&remind=1` (opens the poll's Remind dialog once it's drawn, managers only).
  - **To do** stays visible once loaded (All done. Nice! when empty), so the phone To do pane is never blank.
  - **Chats** (collapsible, key `chat`): polls whose chat has unread messages, newest first (Unread), or every poll with a message (All, max 10;
    toggle kept in localStorage `ichat`). A row shows the poll tile, the writer's avatar, the newest message (`last`), time (`chatWhen`), unread count
    and an @ badge when it tags me (`mentions`). Tapping the poll tile opens the poll
    (`.ch-go`, `?p=<id>`); tapping the rest of the row (`.ch-o`) opens a preview: the last 3 messages (`GET /api/polls/:id/chat`, which marks them read),
    a reply field (`POST /api/polls/:id/chat { body }`) and Open chat (`?p=<id>&chat=1`). The open chat stays listed under Unread after it's been read.
  - Wide screens: To do and Chats side by side. Phones: a To do / Chats switch above them (localStorage `ipane`): icon (`IB_ICON`, shared with
    the cards), label and count per half; the count of unread chats is always green.
- **Polls:** the existing list (search, sort, filter popup with Poll groups, Mine / Invited, Open / Closed groups) and a **Cards / List** switch
  in the toolbar (localStorage `hpview`; wide screens only). Phones always get rows. In row view (`#hp_polls.pcrow`: List, or phones) a card's chat
  is one line under the row: avatar, "Name: message", time, unread count (`.pcc-tr`), no bubble.
- **Calendar:** the existing calendar (Month · Week · 3 days · List, filter panel, colours, icons, linked calendars, swipe, ← / → / t keys) drawn
  in the tab (`#calvtab`) instead of the `#calvdlg` dialog. `data-calvopen` and `calvOpen(day)` switch to the tab.
  Its bar has **Subscribe ▾** (`feedMenu('all')`, also in the Next up head): the all-polls calendar link with options, see [poll-groups](poll-groups.md).

## API
`GET /api/me/badge` → `{ n, chat, todo }` = unread chat messages (`unreadTotals`) + open to-dos (`myTodo` items), for the app icon badge.
 `GET /api/me/polls` now also sends `mentions` per poll (unread messages that tag me, `<@user id>`), for the Chats card's @.
Uses `GET /api/me/todo`, `GET /api/me/upcoming`, `GET /api/me/polls`, `GET /api/me/poll-groups`,
`GET|POST /api/polls/:id/chat` and the calendar's existing sources.

## App icon badge
The installed page sets it with `navigator.setAppBadge` to the number from `GET /api/me/badge` (`badgeSync`): when its own counts change (`appBadge`)
and when the app is opened or left. A failed request leaves the number alone. iPhone only shows it with notifications and Badges allowed in Settings.
`public/sw.js` asks `GET /api/me/badge` after every push (`setBadge`, the push's chat-only `badge` as fallback), so answers, votes, new
questions and rounds update it too. Works for Home Screen apps on iPhone / iPad (iOS 16.4+, notifications allowed) and installed desktop
apps (Chrome, Edge, Safari). Safari revokes a subscription after pushes that show nothing, so `sw.js` always shows one there (silent and closed
right away when that poll is on screen), and `pushResync` subscribes again when the browser dropped it. Android Chrome has no badge API: Android launchers show a dot while a notification is unread.

## Data
No new tables. Page state: `HOME.view` (`inbox` | `polls` | `calendar`), `HOME.chat` (open preview). localStorage: `spotsnooze`
`{ key: until }`, `ichat` (`unread` | `all`), `ipane` (`todo` | `chat`), `hpview` (`cards` | `list`); fold keys stay in `hsec`.

## Permissions
Signed-in only (the signed-out landing page is unchanged). Chat preview / reply follow the chat's own rules (403 → the row links to the poll instead).
Remind opens only for people who can manage the poll.

## Privacy
Nothing new is stored on the server or sent anywhere new. Snooze / view choices stay in the browser.

## i18n / help / tour
All new strings in English + German. `HELP_DOC` (OVERVIEW) describes the tabs. Home tour: tab switch, Spotlight, Next up, To do, Chats,
Polls tab (filter), Calendar tab.

## Acceptance criteria
Tests: `test/home.test.js` (Worker: `mentions`, own reply-by dates in Upcoming, `/api/me/badge`), `e2e/home-tabs.spec.mjs` (tabs, addresses, Back, To do, Remind, Chats preview + reply, Polls list view, Calendar tab, 375 px).
- [x] Signed in, `/` shows the Inbox tab active; `?view=polls` and `?view=calendar` open those tabs; Back returns to the previous tab.
- [ ] The Inbox badge equals open to-dos + polls with unread chat messages.
- [ ] With a to-do due today, the spotlight shows it; Remind me later hides it until reload after 4 h; with none due today / tomorrow there is no spotlight.
- [x] Next up lists a meeting I'm in and a proposed time, and no reply-by date.
- [x] An open poll I own with a reply-by date within 14 days shows "Replies close on your poll" in To do; its Remind opens the Remind dialog.
- [x] A poll with an unread chat message shows in Chats; opening its preview shows the message and clears its unread count; a reply sent there appears in the poll's chat.
- [x] Polls tab: List shows compact rows; Sort → Title A–Z reorders the list and is kept after a reload.
- [x] Opening a poll page keeps open to-dos in the icon badge (`e2e/app-badge.spec.mjs`).
- [x] `GET /api/me/badge` = unread chat messages + open to-dos; 401 when signed out.
- [x] Calendar tab shows Month / Week / List (and 3 days on phones) with the filter panel; the Upcoming / Next up Calendar button opens the tab.
- [x] No horizontal scrolling at 375 px; works in light and dark mode; German text fits.

## Constitution check
- Free plan: no new requests per page load beyond the existing ones; a chat preview is one GET when tapped.
- No dependencies / build step: page code only.
- Privacy: nothing new stored or sent; no new outside service.
- Two languages: every string through `t()` with a German entry.
- Security: user content escaped with `esc()`; no inline handlers (CSP unchanged apart from the script hash).
