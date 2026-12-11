# Ongoing polls (DE *Unbegrenzt*)

A poll with no end date: people can always plan new meetings. Its calendar always starts at this week and rolls forward
every day; answers stay on their real dates. Reminders follow rules ("7 days before next month", "2 weeks after the last
meeting"), people can go back to earlier versions of their own answer, organisers can ask "Still all right?", past days are
greyed out or hidden, and an existing recurring series (or one-off poll) can be turned into an ongoing poll.
Mockup: `docs/mockups/ongoing-polls.html` (option B was chosen: a 4th kind tile).

## Where it lives
- New poll → *Dates*: 4th kind tile **Ongoing** (`kind = 'ongoing'`) with one setting, *Shows ahead* (`horizonDays`, 2–26 weeks).
- Settings → *Dates* (`ongoingSection` in the page): open / closed, *Shows ahead*, *Past days* (greyed out / hidden),
  *Reminders* (rules), *Still all right?* (ask by itself, ask everyone now).
- Settings → card **Ongoing** (manage, series or one-off polls only): converts the poll (`#ongConvert`).
- Code: `src/ongoing.js` (rules, rolling range, saved versions, recheck, convert, cron), helpers passed in as `ONGOING_HELPERS`.

## Data (`migrations/0053_ongoing.sql`, additive)
| column | meaning |
|---|---|
| `polls.kind` | new value `ongoing` (no CHECK on the column) |
| `polls.horizon_days` | how far ahead the calendar shows (default 56, 7–365) |
| `polls.past_mode` | `grey` (default) \| `hide` |
| `polls.remind_rules` | JSON list, ≤ 5: `{ id, n, unit: 'day'\|'week', dir: 'before'\|'after', ref: 'month'\|'week'\|'meeting', to: 'all'\|'unanswered'\|'unconfirmed', on }` |
| `polls.remind_state` | JSON `{ ruleId: last anchor date sent }`, so a rule fires once per occurrence |
| `polls.recheck_auto` | `null` \| `month` \| `meeting` (ask "Still all right?" on the 1st / the day after each meeting) |
| `polls.recheck_at` | when everyone was last asked; answers saved before it are *unconfirmed* |
| `responses.saved` | JSON list of the last 5 saved versions `[{ at, entries }]`, newest first |

- An ongoing poll uses its newest instance. `instances.end_date` is `NOT NULL`, so `rollOngoing` (on every `getPoll` and in
  the hourly cron) keeps `start_date` = max(start, today − 90) and `end_date` = today + `horizon_days`, and drops entries
  before `start_date` (D1 row size, Free plan). It never changes the status (a closed ongoing poll stays closed).
- `getPoll` sends `dates` from this week's Monday (`grey`) or from today (`hide`); saving still accepts the whole stored range,
  so answers on past days are kept. Admins also get `ruleNext` (`{ ruleId: date }`).
- `USER_DATA`: `responses.saved` is exported and deleted with its row (`SELECT *`); `USER_DATA_REVIEWED = '0053'`.
  Privacy policy: paragraph *Earlier versions in ongoing polls* (`PRIVACY_UPDATED` 2026-12-10).

## Endpoints
- `POST /api/polls` and `PATCH /api/polls/:id` take `kind: 'ongoing'`, `horizonDays`, `pastMode`, `remindRules`, `recheckAuto`.
- `POST /api/polls/:id/recheck` (manage): `recheck_at = now`.
- `POST /api/polls/:id/responses/:rid/confirm` (who may edit that answer): bumps `updated_at`, returns `updatedAt`.
- `POST /api/polls/:id/convert { to: 'ongoing' }` (manage; from `series` or `single`, `weekly` → 400).
- `GET /api/polls/:id/responses/:rid` also returns `updatedAt` and, for ongoing polls, `saved`.

## Behaviour
1. **Rolling calendar:** past days of this week get class `past` (hatched, not tappable, `ongDecorate`); with `hide` the
   grid starts today. Best times and *Best days* only list today and later (`ongFut`).
2. **Reminder rules:** a sentence of pickers ("7 days before next month", "2 weeks after the last meeting"). Anchors: the 1st of
   a month, a Monday, or a planned meeting's date. The cron sends from 08:00 UTC on the day `anchor ∓ offset` (`ruleMail`,
   mail kind `reminder`) to everyone / who hasn't answered / who hasn't confirmed, and claims it in `remind_state` first.
3. **Own answer, ⋯ next to Undo / Redo** (replaces the ✕ button, which becomes its last item):
   *Discard changes since last save*, *Back to {time}* (the 5 `saved` versions), *Clear past days* (grey mode), *Clear all*.
   The last three change the answer locally; Send keeps it.
4. **Still all right?** (wording: never "reset"; say *times* / *Zeiten*, never days or *Termine*, since answers can be hours
   and *Termine* means meetings): *Ask everyone now* or `recheck_auto` sets `recheck_at`. Nothing is deleted. A person whose
   answer is older sees the notice *Still all right? You entered some of your times a while ago.* with **Confirm**, and their
   days get an amber dot (`stale`). Unconfirmed answers count **half** in Results (`ongW`, shown as ½; decided 2026-12-10),
   with a note under the calendar.
5. **Convert:** answers of all rounds are merged per person by date into the newest round (newer wins; only the last 90 days),
   people without a row there get one. Other rounds are closed and stay readable in the round switcher, with their meetings
   and questions; chat, Docs, Costs and people are per poll already. A series' *opens N days before* becomes the rule
   "N days before next month/week" (whole weeks as weeks). No way back.

## Acceptance criteria (tests: `test/ongoing.test.js`, `e2e/ongoing.spec.mjs`)
1. Creating an ongoing poll needs no end date; its dates run from this week to today + horizon, and move with the clock.
2. Past days are greyed (not tappable) or hidden per `past_mode`; answers on past days are kept.
3. A rule "7 days before next month" sends once, 7 days before the 1st; "2 weeks after last meeting" sends 14 days after each meeting, once.
4. "Discard changes since last save" restores the last saved answer; "Back to …" restores one of the last 5.
5. "Ask everyone" marks older answers unconfirmed without deleting them; they count half in Results until confirmed, then fully again.
6. Converting a series merges answers by date and leaves old rounds readable; a weekly schedule can't be converted.
7. Entries older than 90 days are dropped; export and account deletion cover `responses.saved`.
8. Everything fits at 360 px in German, light and dark.
