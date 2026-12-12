# People and contacts

Friends, one email = one person, merging, Contacts and contact groups.

- `friends` (0010): friend requests between accounts. A request goes to an email (`to_email`; `to_id` once that address has an account),
  `status` `pending` → `ok` when the other person accepts on their Account page. `POST /api/me/friends` answers the same whether or not
  the address has an account (no probing). Picking a friend in a poll's People tab adds them as their account (`people: [{ uid }]`).
  `contacts` in `GET /api/me/friends` = people in the owner's polls with an address, guests and accounts (from `participants`, not stored separately).
  **One email = one person:** adding someone by an email that has an account adds the account (`upsertPeople`); signing in or changing the
  account email claims that address's guest rows in every poll (`claimGuestRows`, a few merges per call, the rest lazily in `accountRow`);
  the page shows each address once across contact sections (`cgDedup`).
  **Alias domains are one address** (`src/mail-alias.js`): googlemail.com = gmail.com, me.com / mac.com = icloud.com. `email()` in the Worker
  turns every address sent in into the main domain (`mainAddress`); rows stored before that are moved by `foldAliases` (that mailbox at sign-in,
  email change and guest data; everyone in the daily 04:00 UTC sweep). Two accounts that already existed for one mailbox are not merged:
  each address keeps opening its own. Only add a domain when both names always belong to one person and the main one always receives mail.
  Someone who answered without an email (plain link, other name) can be merged into an invited person by the organiser:
  People tab ⋯ → **This is someone invited…** (`pmPick`, banner `pmSuggest` for one clear name match) → `POST .../participants/:pid/merge` (`mergeInto`).
  Guests too: a guest answering with an address already in the poll becomes that row under its saved name (`guestRowsByEmail` in
  `createResponse`; a name match with another address is refused, `name_other_email`); new guest rows keep their address.
  Old splits are merged by `mergeEmailDupes` (People tab, managers opening the poll, daily 04:00 UTC sweep `mergeEmailDupesAll`).
  Signed-in callers get account avatars on people and answers (`avOut`: People tab, `people`, `responses`; the day panel shows them too).
  The page no longer shows friend requests (API kept): the Account page's **Contacts** card and the Add-people popup share one
  contacts engine (`contactGroups` / `contactListHtml`): saved contacts (`favourites`, 0013),
  people from your polls (`contacts` + accepted `friends`) and contacts imported in the browser (never stored unless saved).
  **Contacts** = the `favourites` table (name kept for the table and `/api/me/favourites`; the UI says Contacts / Saved): one row per
  address (the key), editable via `PATCH /api/me/favourites/:id { name, email, note, namePref }` (Contacts card ✎ → `ctEdit`; 0037 `note`,
  `name_pref`). `GET /api/me/friends` adds `other` = the name the address goes by in polls I own (account name, else newest answer name);
  which name shows = the contact's own `name_pref` (✎ Edit contact: Default / Keep my name / Use theirs) ?? the account toggle on the Contacts card (`users.contact_names` 0043, `'mine'` default, `setContactNames`, page `ctPref`). `theirs` follows their name (per contact: saved name updated; by toggle: display only); `mine` relabels them for me in polls I manage:
  `cnames` (`contactNames`, manage only, never to viewers) in `GET /api/polls/:id` / `.../participants`, applied by `cnSet` / `cnPoll`
  (answers, busy, People tab, chat), their own name kept in `theirName`.
- **Send invite** (People tab): people with an email who were never invited (`isFresh` in `renderParts`) get a highlighted row button (`.pinv`; labelled on wide screens,
  tinted icon on phones), and the bar has one filled **Invite {n}** for all of them (`data-pinvfresh`, who is meant is in its tip). Already invited people keep the small resend icon.
- **Bar above the list** (`.ptools.one`): select all, counts, Remind, Add people, Invite {n}, all `.btn.sm` in one row. Up to 720 px, Remind and Add people (`.pic`) are icons;
  on phones the counts are just "answered/all" (`.pcnt1`). With people selected, the "n selected" text goes up to 720 px and Add people up to 900 px. It wraps rather than overlaps.
- `contact_groups` (0019): private named sets of people per account (`name`, `icon` emoji, `members` JSON `[{name,email}]`; max 50 groups,
  100 people each), sent as `groups` in `GET /api/me/friends`, managed via `POST /api/me/groups`, `PATCH|DELETE /api/me/groups/:id`.
  The Contacts card shows them as a rail of tiles (editor dialog `grpOpen`; 👥 on a contact row = its Groups sheet); the Add-people popup
  lists them first (`pdGroupsHtml`: "Add N" = members not in the poll, ⌄ = one by one; search matches group and member names).
  People tab: select people → Save as group. A group added from the Add-people popup is **linked** (0024): `POST /api/polls/:id/groups { groupId }`
  stores `poll_groups` (copy of name + icon) and marks its people `participants.group_id`; `updateGroup` runs `syncGroup` for every linked poll
  (new members added, and invited when the group's people there were; removed ones deleted unless they answered, then just ungrouped).
  `DELETE /api/polls/:id/groups/:gid[?people=1]` unlinks; deleting the group ungroups. The People tab shows linked groups as collapsible
  headers (`pgShut`, localStorage `pgrp:<poll>`); `GET .../participants` sends `groups` and each person's `groupId`.
  Contacts whose address has an account carry that account's `avatar` / `avatarImg` (`accountsByEmail`; pictures via `GET /api/users/:uid/avatar`,
  signed-in only); imported ones are looked up with `POST /api/me/contacts/lookup`. Your own address is never a contact (`isMe`, server checks).
