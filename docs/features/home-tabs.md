# Home tabs (Inbox · Polls · Calendar)

The signed-in home page opens on what needs you (to-dos, chats, next meetings); polls and the calendar get a tab each.

## Purpose
People open when-who to answer something or catch up on a chat. The old overview put polls first and pushed those down the page.

## Behaviour
- **Band:** greeting (`Good morning, {name}` by time of day) + one line ("N things need you today, M chats have news"), New poll, and the
  tab switch under the greeting: **Inbox** (badge = open to-dos + unread chats, green), **Polls** (badge = polls not hidden), **Calendar**
  (badge = meetings today, only when > 0). Address per tab: `/` = Inbox, `/?view=polls`, `/?view=calendar`; switching uses `history.pushState`,
  so Back / Forward move between tabs. Phones: the switch fills the width, only Inbox keeps its badge.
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
    and an @ badge when it tags me (`mentions`). Tapping a row opens a preview: the last 3 messages (`GET /api/polls/:id/chat`, which marks them read),
    a reply field (`POST /api/polls/:id/chat { body }`) and Open chat (`?p=<id>&chat=1`). The open chat stays listed under Unread after it's been read.
  - Wide screens: To do and Chats side by side. Phones: a To do / Chats switch above them (localStorage `ipane`).
- **Polls:** the existing list (search, sort, filter popup, Mine / Invited, Open / Closed groups) plus a **poll-group chip row** above it
  (All polls · each group from `FD.list` with its icon and count · + New group → `fdOpen()`); a chip sets the filter's Poll groups to that one group.
  A **Cards / List** switch in the toolbar (localStorage `hpview`); List = one compact row per poll. Phones always get the compact rows.
- **Calendar:** the existing calendar (Month · Week · 3 days · List, filter panel, colours, icons, linked calendars, swipe, ← / → / t keys) drawn
  in the tab (`#calvtab`) instead of the `#calvdlg` dialog. `data-calvopen` and `calvOpen(day)` switch to the tab.

## API
No new endpoints. `GET /api/me/polls` now also sends `mentions` per poll (unread messages that tag me, `<@user id>`), for the Chats card's @.
Uses `GET /api/me/todo`, `GET /api/me/upcoming`, `GET /api/me/polls`, `GET /api/me/poll-groups`,
`GET|POST /api/polls/:id/chat` and the calendar's existing sources.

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
Polls tab (group chips, filter), Calendar tab.

## Acceptance criteria
Tests: `test/home.test.js` (Worker: `mentions`, own reply-by dates in Upcoming), `e2e/home-tabs.spec.mjs` (tabs, addresses, Back, To do, Remind, Chats preview + reply, Polls list view, Calendar tab, 375 px).
- [x] Signed in, `/` shows the Inbox tab active; `?view=polls` and `?view=calendar` open those tabs; Back returns to the previous tab.
- [ ] The Inbox badge equals open to-dos + polls with unread chat messages.
- [ ] With a to-do due today, the spotlight shows it; Remind me later hides it until reload after 4 h; with none due today / tomorrow there is no spotlight.
- [x] Next up lists a meeting I'm in and a proposed time, and no reply-by date.
- [x] An open poll I own with a reply-by date within 14 days shows "Replies close on your poll" in To do; its Remind opens the Remind dialog.
- [x] A poll with an unread chat message shows in Chats; opening its preview shows the message and clears its unread count; a reply sent there appears in the poll's chat.
- [ ] Polls tab: tapping a poll-group chip shows only that group's polls; List shows compact rows.
- [x] Calendar tab shows Month / Week / List (and 3 days on phones) with the filter panel; the Upcoming / Next up Calendar button opens the tab.
- [x] No horizontal scrolling at 375 px; works in light and dark mode; German text fits.

## Constitution check
- Free plan: no new requests per page load beyond the existing ones; a chat preview is one GET when tapped.
- No dependencies / build step: page code only.
- Privacy: nothing new stored or sent; no new outside service.
- Two languages: every string through `t()` with a German entry.
- Security: user content escaped with `esc()`; no inline handlers (CSP unchanged apart from the script hash).
