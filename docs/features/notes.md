# Docs (notes and files per poll)

A **Docs** tab in every poll with notes written in Markdown (agenda, minutes, directions). File uploads are built but switched off.

## Purpose
Longer text that belongs to a poll gets lost in the chat. Docs keeps it in one place, next to Questions and People.

## Behaviour
- One set of notes per poll (a series shares it across rounds, like the chat). Tab **Docs** (`docs`, icon `doc`) with a count badge.
  People who can't edit only see the tab when there is at least one note.
- The tab lists the notes (title, who edited it last, when); tapping one opens it, rendered from Markdown (`mdRender`). Editors get
  **New note**, Edit, Delete (asks first) and ↑ / ↓ to reorder; the ⌄ button at the right shows or hides a note.
- Editor: title + text box with **Write / Preview** and an icon toolbar (bold, italic, heading, list, checklist, link, code); ⓘ explains the
  Markdown. Ctrl/⌘ + S saves, Esc cancels (asks when there are unsaved changes).
- Saving sends the `updated_at` it started from (`base`); if someone else saved meanwhile the Worker answers 409 and the page offers
  **Reload** (drop mine) or **Save anyway** (overwrite).
- Markdown supported: `#`–`###` headings, **bold**, *italic*, ~~strike~~, `code`, fenced code blocks, bulleted / numbered / `- [ ]` lists,
  `>` quotes, `---`, simple `|` tables and links (only `http(s):` and `mailto:`, opened in a new tab). Everything is escaped first, no HTML passes.

## File uploads (off)
Built and tested, off unless both an R2 bucket binding `FILES` and the variable `UPLOADS = "on"` exist (`filesOn(env)`); production has neither.
- Limits: `FILE_MAX` 5 MB per file, `POLL_FILES_MAX` 25 MB per poll, `SITE_FILES_MAX` 8 GB for the whole site (R2's free tier is 10 GB).
  Types: images (png, jpeg, gif, webp), PDF, plain text, Markdown, CSV.
- When on, the editor shows **Attach** (📎, with "used of 25 MB"), which uploads and inserts a `[name](/api/polls/:id/files/:fid)` link.
  Not yet handled: guests of a password-protected poll can't load attached images (the file URL takes the password only as a header).
  Files are served with `x-content-type-options: nosniff`, `content-security-policy: sandbox` and as a download unless they are images.

## API
- `GET /api/polls/:id/notes` → `{ notes: [{ id, title, body, pos, by, at }], can, files? }` (`files` = `{ used, max, perFile, list }` when uploads are on).
- `POST /api/polls/:id/notes { title, body }` → `{ note }` (201). `PUT …/notes/:nid { title, body, base, force? }` → `{ note }` or 409 `{ at, by }`.
  `DELETE …/notes/:nid`. `PUT …/notes/order { ids }`.
- `POST /api/polls/:id/files` (raw body; `content-type`, `x-file-name`) → `{ file: { id, name, type, size, url } }`; `GET …/files/:fid`; `DELETE …/files/:fid`.
  All 404 "File uploads are off" while off.
- `POST /api/polls { notes: [{ title, body }] }` (from a preset, up to 10) creates the first notes; see [presets](presets.md).
- `GET /api/polls/:id` adds `notes: { n, can }`. `GET /api/config` adds `uploads: { on, perFile, perPoll }`.
- Code: `src/notes.js` (`notesRoute`), wired in `route()` of `src/worker.js`.

## Data
0044: `poll_notes (id, poll_id, title, body, pos, created_by, updated_by, created_at, updated_at)`,
`poll_files (id, poll_id, note_id, user_id, name, type, size, r2_key, created_at)`. Both go with the poll (`pollDeleteStmts`, also retention;
R2 objects are removed too). Note edits count as poll activity (they set `polls.updated_at`).
Page state: `P.docs` (`{ list, open, edit }`).

## Permissions
- Read: everyone who can open the poll (`GET /api/polls/:id` rules: the poll password unless organiser). Guests too.
- Write (notes and files): cap `edit` (owner, admins, editors). Deleting a file: its uploader or cap `manage`.

## Privacy
Notes are stored with the account that created / last edited them. Export: notes and files in polls I own or that I created / edited / uploaded.
Account deletion: notes and files of owned polls go with the polls; my uploads elsewhere are deleted; notes I wrote in other people's polls
stay (they belong to the poll) but lose the link to my account. Described in `renderPrivacy` (files only while uploads are on).

## i18n / help / tour
All strings in English + German. `HELP_DOC` mentions Docs. Poll tour: one step on `#pane-docs`.

## Acceptance criteria
Tests: `test/notes.test.js` (Worker), `e2e/notes.spec.mjs` (browser).
- [x] Owner and editors can create, edit, reorder and delete notes; viewers, participants and guests get 403 on writes.
- [x] Anyone who can open the poll can list notes; a password poll needs the password (401 without).
- [x] Title 1–120 characters, text ≤ 50,000 characters, ≤ 50 notes per poll (400 otherwise).
- [x] Saving with an old `base` answers 409; `force: true` overwrites.
- [x] Deleting the poll deletes its notes; the export lists my notes; deleting my account keeps notes in others' polls without my id.
- [x] Uploads off: every `/files` request answers 404 and `/api/config` says `uploads.on = false`; the editor shows no Attach button.
- [x] Uploads on (test bucket): upload, download headers, 5 MB per file and 25 MB per poll limits, type check, delete.
- [x] Browser: an owner writes a note with a heading, a list and a link and sees it rendered; a guest sees the Docs tab and the note, without edit buttons.
- [x] No horizontal scrolling at 375 px; German text fits; light and dark mode.

## Constitution check
- Free plan: one GET when the tab opens; R2 stays off (and capped under the free 10 GB when turned on).
- No dependencies: the Markdown renderer is ~60 lines in the page.
- Privacy: new tables in `USER_DATA`; privacy policy updated; nothing sent to a new outside service.
- Security: Markdown escaped before formatting, links limited to http(s) / mailto; files served sandboxed with nosniff.
