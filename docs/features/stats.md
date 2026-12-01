# Usage stats

How much the site is used: anonymous daily totals and a dashboard for the site's owner.

## Behaviour
- **Page `?stats`** (`renderStats`, linked in the account menu for the owner only): tiles (accounts, sign-ins, emails sent, answers),
  a column chart per metric over 7 / 30 / 90 days (hover or focus a day for its number), emails by type, and the same numbers as a table.
- Days before counting started are gaps, not zeros. Sign-ups, polls and answers were backfilled from rows that still existed (0046).
- **Traffic is not counted here.** The page links to Cloudflare (visits) and Resend (delivered, bounced).
- "Sign-ins" = codes verified. Sessions last 30 days, so it is not the number of active people.

## API
- `GET /api/stats?days=7|30|90` (`statsRoute`, `src/stats.js`): `{ days, since, total: { users, polls, answers }, metrics: { name: [n | null] } }`.
- `GET /api/me` adds `stats: true` for the owner.
- `count(env, { metric: n })` adds to today; errors are logged, never thrown. `countMail` counts per recipient from `sendEmail` /
  `sendEmailBatch`: `kind` on the message (`code` `invite` `reminder` `digest` `other`), `tally` collects a run of emails into one write.
- Metrics: `signup` `login` `poll` `answer` `ai` `mail.<kind>` `mail_fail`, `total.users|polls|answers` (cron, 23 UTC), `counting` (start day).

## Data
- `daily_stats` (0046): `day` (UTC), `metric`, `n`.

## Permissions
Only the account whose email is the secret `STATS_EMAIL` (`npx wrangler secret put STATS_EMAIL`). Everyone else, and every account when it isn't set, gets 404.

## Constitution check
- **Free plan:** one small D1 write per counted event; runs of emails (digests, meeting emails) share one.
- **Privacy:** totals only, no ids, addresses or IPs (`USER_DATA`: `skip`). The policy says so. No outside service.
- **Languages:** page in English and German.

## Acceptance criteria
- [x] Signing in counts a login; only a new account also counts a sign-up.
- [x] Creating a poll and answering count one each; emails count per recipient and by type, failures separately.
- [x] If counting fails, the action still works.
- [x] Guests, other accounts and an unset `STATS_EMAIL` get 404; only the owner gets `stats` in `/api/me`.
- [x] Days before the start are null for metrics that couldn't be backfilled; the snapshot keeps past totals.
- [x] The owner opens the page from the account menu and can switch the range.
