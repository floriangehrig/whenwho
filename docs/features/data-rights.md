# Your data and retention (GDPR)

Export, account deletion and deleting stale polls.

- **Your data** (Account page, GDPR rights): `GET /api/me/export` = JSON copy of everything about the account (secret columns
  like `*_hash` / tokens stripped; owned polls in full, polls answered by title); `POST /api/me/delete` emails a code (`login_codes` key
  `delete:<user id>`, can't sign in), `POST /api/me/delete/verify` `{ code }` deletes the account, its owned polls (with everyone's answers
  and chat), its answers / messages / reactions / shared busy hours in other polls, calendars (Google grant revoked), contacts and groups,
  then emails a confirmation. Both are driven by **`USER_DATA`** in the Worker: every table with its export SQL and delete SQL (or `skip`
  with a reason), in deletion order. Restriction / objection requests go by email (`CONTACT_EMAIL`, mailto on the card).
- **Retention** (GDPR storage limitation): once a day (03:17 UTC cron run) `deleteStalePolls` deletes up to 25 polls with no activity
  for `RETAIN_MONTHS` (default 12, `"0"` = off): no poll change, answer, chat message or chat read since, and (single polls, or series
  rounds with meetings) the last day has passed. 14 days before (`RETAIN_WARN_DAYS`) the owner is emailed (`retentionWarning`,
  `polls.retention_warned_at`, 0021); only polls warned in the current quiet spell are deleted, and the owner opening the poll
  (`getPoll`) clears the mark and keeps it. Uses `pollDeleteStmts` (same as deleting a poll). Stated in `renderPrivacy`.
