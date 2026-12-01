# Docs (notes and files per poll)

A **Docs** tab in every poll with notes written in Markdown (agenda, minutes, directions). File uploads are built but switched off.

## Purpose
Longer text that belongs to a poll gets lost in the chat. Docs keeps it in one place, next to Questions and People.

## Behaviour
- One set of notes per poll (a series shares it across rounds, like the chat). Tab **Docs** (`docs`, icon `doc`) with a count badge.
  People who can't edit only see the tab when there is at least one note.
- **The tab** (`docsDraw`) lists the notes as cards: title and up to three lines of plain-text preview (`docsPreview`), nothing else. “Not saved” shows on a
  card only while a save failed or conflicts. Editors get **New note** (created at once as “Untitled note”, opened, title selected).
- **An open note** is a full-screen dialog that slides up (`#docdlg`, state `DX`), for everyone: Back, save state, ⋯ menu (Copy link; editors also
  Move up / Move down / Delete), title, who / when, text in a 760 px column. Readers and guests get it read-only.
  It has its own address `?p=…&doc=<note id>` (`docsOpen` pushes it, `docsUrl` opens / closes to match it on Back, Forward and load; an unknown id says so).
  Copy link holds only `p` and `doc`, never a personal-link key. Esc closes an open menu first, then the note.
- **Editing** (editors) is typing into the finished text (`contenteditable`), without Markdown symbols. Nothing around the text being edited is tinted or boxed.
  - Toolbar (top; on phones at the bottom, above the keyboard via `dxVv`): text style (Text, Heading, Subheading, Quote, Code), bold, italic, list,
    numbered list, checklist, link, + (table, divider; Attach when uploads are on), undo, redo. In a table it gets a table menu (add / delete row or column, delete table).
  - At the start of a line `# `, `## `, `- `, `1. `, `[] `, `> `; `---` or ``` + Enter; `/` in an empty line opens the same choices. Ctrl/⌘ + B, I, K (link), S (save now), Z.
  - Enter continues a list (a checklist item starts unticked), twice ends it; Backspace at the start of a line takes it out of its list / style, then joins it to
    the line above. Tab / Shift+Tab indent list items and move between table cells. Checklist boxes are drawn with CSS (`li.md-task[data-done]`): press one to tick it,
    or Ctrl/⌘ + Enter.
  - A press on a link opens its popover (address, open, remove; Ctrl/⌘ + click opens it directly).
  - Pasted text is taken as plain text and formatted through `mdParts`; copying inside the app keeps formatting (`text/x-when-who`). Dropping is off.
  - Block changes are made by hand (`dxTo`, `dxEnter`, `dxBack`, …), so undo is ours too (`dxSnap` / `dxUndo`). `dxTidy` cleans up what browsers leave behind.
- **Text ↔ Markdown:** `mdParts` / `mdRender` render; `mdFromDom` writes Markdown again. A block that wasn't changed keeps its source byte for byte (`MDSRC`).
  Text that would turn into formatting is escaped (`\*`), only where needed: `mdText` renders each try and compares.
- **Autosave**: every change saves about 1 s later (one save at a time, `base` = last `updated_at`); closing the note, switching tab or hiding
  the page saves at once; the page warns before closing while a save is pending. The header shows Saving… / Saved / Not saved · Retry / Add a title
  (a note closed without a title becomes “Untitled note”).
  If someone else saved meanwhile the Worker answers 409 and the note shows **Reload** (take theirs) or **Keep mine** (`force: true`).
- Markdown supported: `#`–`####` headings, **bold**, *italic*, ~~strike~~, `code`, fenced code blocks, bulleted / numbered / `- [ ]` lists (nested by indent),
  `>` quotes, `---`, simple `|` tables, `\` escapes and links (only `http(s):` and `mailto:`, opened in a new tab). Everything is escaped first, no HTML passes.

## File uploads (off)
Built and tested, off unless both an R2 bucket binding `FILES` and the variable `UPLOADS = "on"` exist (`filesOn(env)`); production has neither.
- Limits: `FILE_MAX` 5 MB per file, `POLL_FILES_MAX` 25 MB per poll, `SITE_FILES_MAX` 8 GB for the whole site (R2's free tier is 10 GB).
  Types: images (png, jpeg, gif, webp), PDF, plain text, Markdown, CSV.
- When on, + in the toolbar offers **Attach a file** (📎, with "used of 25 MB"), which uploads and inserts a `[name](/api/polls/:id/files/:fid)` link.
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
Page state: `P.docs` (`{ list, live: { [note id]: { title, body, base, dirty, st, conflict } } }`) and `DX` (the open note: `nid`, `ed`, undo stacks).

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
- [x] Uploads off: every `/files` request answers 404 and `/api/config` says `uploads.on = false`; the editor offers no Attach.
- [x] Uploads on (test bucket): upload, download headers, 5 MB per file and 25 MB per poll limits, type check, delete.
- [x] Browser: cards show only title and preview; a note opens full screen with its own address, reload reopens it, Back / Esc close it.
- [x] Browser: an owner types a heading, nested list, checklist, link and `/` table without Markdown symbols; literal `*stars*` and `<script>` stay text; it saves by itself; ticking saves; undo works; a conflicting save offers Keep mine.
- [x] Browser: every toolbar style and list, joining lines, table changes, pasting, refusing `javascript:` links, move and delete.
- [x] Browser: editing one block leaves the others byte-identical; every other block and preset note renders the same after being written again.
- [x] Browser: a guest reads the note full screen, without toolbar or editable text.
- [x] No horizontal scrolling at 375 px; German text fits; light and dark mode.

## Constitution check
- Free plan: one GET when the tab opens; R2 stays off (and capped under the free 10 GB when turned on).
- No dependencies: the Markdown renderer, writer and editor are plain JS in the page.
- Privacy: new tables in `USER_DATA`; privacy policy updated; nothing sent to a new outside service.
- Security: Markdown escaped before formatting, links limited to http(s) / mailto; files served sandboxed with nosniff.
