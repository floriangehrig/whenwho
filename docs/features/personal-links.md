# Personal links

Per-guest answer links signed with `LINK_KEY`, and per-guest emails.

- **Personal links** (0031, needs secret `LINK_KEY`; without it `GET /api/config` sends `personalLinks: false` and nothing changes): a guest row's
  own link `/?p=<poll>#k=<pid>.<token>`, token = HMAC(`LINK_KEY`, poll:pid:`participants.link_ver`) (`linkToken` / `personalLink`), so nothing
  secret is stored; `POST .../participants/:pid/link/reset` bumps `link_ver` (old link dead), `GET .../link` returns it (People ⋯ menu, manage).
  The page keeps it as `plink:<poll>` and sends `x-person-key` (never when signed in; accounts sign in). `personByKey` then makes that row the
  answerer in `createResponse` / `updateResponse` (name locked) / `canEditResponse` / `formIdentity`, passes `requireInvited` (invited-only polls
  need no sign-in through it) and `GET /api/polls/:id` sends `person = { pid, name, responseId }` ("Answering as …", `personMe()`), or `{ bad }`.
  Invites, reminders and round-opened emails give each guest with an email their own message via `sendMail({ links })` →
  `sendEmailBatch` (Resend `/emails/batch`, one subrequest per 100); accounts and the rest get the BCC copy as before.
