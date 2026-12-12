# Accounts, sign-in and roles

Sign-in by code, changing the email, roles and capabilities, tabs per role, invited-only polls.

  Sign-in is a 6-digit code emailed to the address (`login_codes`, hashed, 10 min, 5 tries). There is no password login.
  gmail.com / googlemail.com (and icloud.com / me.com / mac.com) sign in to the same account (people-and-contacts.md, `src/mail-alias.js`).
  Changing the account email (`POST /api/me/email`, then `.../email/verify`) sends a code to the new address, stored in
  `login_codes` as `change:<user id>:<address>` (so it can't sign anyone in); on success it updates `users.email` and the copies
  in `participants` / `responses` (the account's), owned polls' legacy `admin_email` and `friends.to_email`, and notifies the old address.
  `?account&signup` opens the sign-up form when signed out (linked from emails, notifications.md → App card in emails).
  Guest answers made in the same browser without an email are moved in on sign-in by their edit keys (`POST /api/me/claim-guest`, guest-mode.md).
  Only the owning account can manage a poll, unless it gives people **roles** (0026, `participants.role` = `admin` | `editor` | `viewer`,
  accounts only, set by the owner in the People tab's role menu via `PUT /api/polls/:id/participants/:pid/role`). The Worker checks
  capabilities, not ownership: `roleOf` / `isAdmin(request, env, poll, cap)` / `requireAdmin(…, cap)` / `adminPoll(…, cap)` with
  `see` (viewer: hidden answers, all rounds, owner-only questions, people without emails; no poll password needed) ‹ `edit` (editor: meetings,
  questions, round dates / status, next round, AI suggest) ‹ `manage` (admin: settings, people, emails, others' answers, chat deletes) ‹ `own`
  (owner: delete poll, roles; role holders can only be removed by the owner). `GET /api/polls/:id` sends `role` and `can`; the page's
  `normRole` sets `isAdmin` = `can.edit` (organiser view) and uses `canSee()` / `canManage()` / `isOwnerP()` for the rest.
  Emails sent by admins count toward the owner's daily cap.
  Everyone gets the organiser's tab row minus Settings (the gear): Availability · Meetings · Questions · People, minus tabs the organiser switched off (poll-tabs.md). A series' rounds are managed in
  Settings → **Rounds** (rows with a ⋯ menu, a tap edits the round in its row; schedule for new rounds; `roundsSection` / `renderSeries`); others switch rounds with the header's round chip.
  For non-organisers People is read-only from `people` in `GET /api/polls/:id` (names + answered this round, no emails;
  not sent when answers are hidden, so the tab disappears).
- `polls.invited_only` (0014): only invited people may answer. They must be signed in, as an account in the poll's `participants`
  or with the email of a guest row the owner added (that row then becomes the account's). The owner can always answer.
  Adding people (`POST .../participants`, invites) requires an email address, except friends picked by `uid`.
