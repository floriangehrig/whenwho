# Guest mode (no account)

What people without an account can do, how their answers follow them into an account, and how they delete their data.
Creating polls still needs an account (`createPoll` → 401); the New poll draft survives sign-in via `pendingPoll`.

- **Answering**: name + optional email (`createResponse`); the edit key is kept in localStorage `resp:<poll>:<round>`
  (`{id, editKey, name}`), question answers in `form:<poll>:<round>` (`{id, key}`), personal links in `plink:<poll>` (personal-links.md).
  The sent line (`ansHelp1`) shows the warning below (sign-up pre-filled via `data-prefill`, Copy edit link)
  and **Delete my data in this poll** (when there is an edit key or personal link).
- **Only-on-this-device warning** (`guestWarn`, `.notice.warn.gw`, spans only so it fits inside the help `<p>`): "Only saved on this
  device", why (clearing browser data or another device loses access), the three account perks from the guest pitch and
  Create free account (+ Copy edit link on a poll). Shown to guests under their sent answer and in the home card; not before a first answer.
- **Guest home**: each sent answer adds `{id, title, at}` to localStorage `guestPolls` (`guestPollAdd`, max 30); the signed-out landing
  page (`renderLanding`) shows **Your polls in this browser** with ✕ (`data-gforget`, list only) and a sign-up button.
- **Claim on sign-up / sign-in**: `claimGuestData()` runs after `/auth/verify` and on load when signed in and keys exist. It sends
  `guestItems()` (6 per call) to `POST /api/me/claim-guest { items: [{ poll, rid | fid, key }] }`. The Worker (`claimGuest`, `guestByKey`)
  checks each edit key against `responses.edit_hash` / `form_answers.edit_hash`; the guest participant then becomes the account's row
  (`toAccountRow`) or is merged into it (`mergeInto`). Name-only proof never counts. Keys are removed afterwards (also stale ones),
  `guestPolls` too. One failed-attempt mark per call with bad keys (`claim` throttle). Guests with a matching email were already
  linked by `claimGuestRows` (accounts-and-roles.md).
- **Delete in one poll**: `DELETE /api/polls/:id/me?rid=|fid=` (`deleteGuestInPoll`), proof = `x-edit-key` + rid, `x-form-key` + fid or
  `x-person-key`; removes the participant with every round's answer, question answers and shared busy hours (`removeParticipantStmts`).
  Signed in → 400 (accounts use Leave poll). Throttled like name checks.
- **Name-only proof** (`x-edit-name`, "That's me"): may still load and edit an answer, but never delete it (`canEditResponse(…, { byName: false })`
  in `deleteResponse` / `deleteForm`). The page shows a hint instead of pretending the removal worked.
- **Everything under an email**: Account page signed out → **Answered without an account?** (`guestDataCard` / `guestDataWire`).
  `POST /api/auth/guest-data { email, turnstileToken }` emails a code (`login_codes` key `guest,<address>`: a comma is never in an email,
  so it can't sign in; same send limits as sign-in, same reply whether or not anything exists). `POST /api/auth/guest-data/export | delete
  { email, code }` returns a JSON copy (secret columns stripped) or deletes all guest rows (`user_id IS NULL`) matching `GUEST_OF`
  (row email or an answer's email) with their answers / question answers / busy hours, plus answers with that email left without a person,
  then emails a confirmation. Accounts are never touched. One code = one action.
- **Forget this browser** (? menu, signed out, `forgetBrowser`): removes `resp:*`, `form:*`, `plink:*`, `guestPolls`, `myName`, `myEmail`.
- Privacy policy: the "Answering without an account" bullet in `renderPrivacy`.
- Tests: `test/guest-data.test.js`, `e2e/guest-mode.spec.mjs`.
