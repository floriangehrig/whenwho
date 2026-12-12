# Poll tabs

The tab bar of a poll, which optional tabs a poll has, and the yellow dots on tabs. Mockup: `docs/mockups/poll-tabs.html` (design D).

## Tab bar
- Content tabs, left to right: Availability · Meetings · Questions · Lists · Costs · Docs · People (`pollTabList`, which also decides
  who sees which tab: accounts-and-roles.md). **Settings** is a gear icon at the right end (organisers with `manage`; `.aset`).
- Same look at every width: icon above label, tabs spread over the whole bar, count at the icon's corner, a divider before the gear.
  The bar hangs over the lower edge of the blue header by 24–30 px (`.band+.wrap:has(>.atabs)`).
- Desktop shows every tab (the row still scrolls sideways as a fallback on narrow windows).
- Phones (≤ 560 px): smaller type. With more than 5 content tabs, the 5th and later fold into **More ⋯** (`nav[data-fold]`,
  `.ovf` buttons hidden, `details.amore` menu). A tab picked from More takes the 4th slot and the 4th tab moves into More
  (`tabFold`, pinned in `P.tabPin` until another tab is picked from More), so the open tab is always in the row and
  "⋯ More" never changes. `tabMoreSync` re-applies the fold and rebuilds the menu rows (with counts) on every tab switch.
- `nav[data-tabs]` lists the tabs; `qTabsSync` re-renders the bar when that list changes.

## Switching tabs off (0051)
- `polls.tabs_off` (TEXT, comma list, NULL = all on) holds the switched-off tabs out of `meetings`, `questions`, `lists`, `costs`, `docs`
  (`OPTIONAL_TABS` in the Worker). Availability, People and Settings can't be switched off.
- API: `tabsOff` (array) on `POST /api/polls`, `PATCH /api/polls/:id` and in presets (`PRESET_KEYS`); unknown names → 400 `Invalid tabs`.
  `GET /api/polls/:id` sends `poll.tabsOff` (always an array). Not sent = unchanged; on create, not sent = all on.
- Page: **Tabs** section (switch rows, `tabRows`) in Settings (`s_tab_<k>`) and in New poll (`n_tab_<k>`). A blank new poll starts with
  Costs and Docs off (`TABS_OFF_NEW`); a preset without `tabsOff` starts with all on. `tabOff(k)` hides the tab for everyone.
- A switched-off tab only hides: its data stays and the API still serves it, so switching it on again brings everything back.

## Yellow dots
- Same dot as "something to do here" (`.tdot`, `--maybe`): set by `tabDotsSync` from the to-do strip's tabs (`P.todoTabs`) plus `tabNew()`.
- **New**: `GET /api/polls/:id` sends `notes.last` and `costs.last` = when someone *else* last added a note / cost (own ones don't count:
  notes by user id, costs by my participant id). `costs.last` is left out when the poll hides answers from me.
  The page keeps `seen:<docs|costs>:<poll id>` in localStorage, set whenever that tab is open; a dot shows while `last` is newer.
  Never opened = a dot once anything by someone else exists.
- More gets a dot when a folded tab other than the open one has one; menu rows carry their own dot.

## Acceptance
- An organiser with all 7 content tabs sees 4 + More + gear on a 360 px phone, no label cut off, in English and German.
- Picking People from More: People shows in the 4th slot (marked open), Lists moves into More, and More still reads "⋯ More" and opens again.
- Switching Costs off in Settings removes the tab for everyone after saving; switching it on shows the old costs again.
- Someone else adds a doc → I see a yellow dot on Docs (or on More) until I open Docs. My own new doc gives me no dot.
- Tests: `test/poll-tabs.test.js` (Worker), `e2e/poll-tabs.spec.mjs` (page).
