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
  - Toolbar (top; on phones at the bottom, above the keyboard via `dxVv`): text style (Text, Heading 1–6, Quote, Code), bold, italic, list,
    numbered list, checklist, link, + (table, divider; Attach when uploads are on), undo, redo. In a table it gets a table menu (add / delete row or column, delete table).
  - At the start of a line `# ` … `###### ` (Heading 1–6), `- `, `1. `, `[] `, `> `; `---` or ``` + Enter; `/` in an empty line opens the same choices. Ctrl/⌘ + B, I, K (link), S (save now), Z.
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
- Markdown supported: `#`–`######` headings (rendered as `h1`–`h6` inside `.md`; `######` is small caps, muted), **bold**, *italic*, ~~strike~~, `code`, fenced code blocks, bulleted / numbered / `- [ ]` lists (nested by indent),
  `>` quotes, `---`, simple `|` tables, `\` escapes and links (only `http(s):` and `mailto:`, opened in a new tab). Everything is escaped first, no HTML passes.

## Writing tools (outline, callouts, find, templates, history, comments, sharing)
Mockup: `docs/mockups/docs-features.html` (numbers 1, 3, 5, 6, 7, 8). Code: page (`dxToc…`, `dxFind…`, `dxTpl…`, `dxHist…`, `dxCmt…`), Worker `src/notes-more.js`.
- **Outline (1):** the note's top-level headings as a list: a column left of the text on wide screens (≥ 1100 px), a sheet from the header's
  ☰ button on narrower ones. A press scrolls to the heading; the one in view is marked. Each heading with text under it can be **folded**
  (chevron in the outline, or a press left of the heading in the text): the blocks up to the next heading of the same or a higher level are
  hidden with a generated stylesheet (`#dx_fold`, no change to the text or its Markdown) and the heading shows “n hidden”. Folds last while the
  note is open. Under the outline: words, minutes to read, ticked / all checklist items. Readers get it too.
- **Callouts (3):** Info, Tip and Warning boxes in + (Insert) and the / menu, saved as GitHub-style `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`
  quotes (`[!IMPORTANT]` / `[!CAUTION]` show as Info / Warning). Choosing the same one again turns it back into text; Enter on an empty line leaves it.
- **Find (8):** Ctrl/⌘ + F in an open note (or ⋯ → Find in note) opens a find bar: matches are highlighted (CSS Custom Highlight API), Enter /
  Shift+Enter or the arrows go to the next / previous one (unfolding its section), Esc closes it. Readers too.
- **Print, download (8):** ⋯ → Print or save as PDF (print layout: only the title, meta and text) and Download (.md, the note's Markdown with the title as `#`).
- **Email to everyone (8):** ⋯ → Email to everyone (cap `manage`, email set up): `POST …/notes/:nid/send` sends the note as text with a link
  to it (`?p=…&doc=…`) to everyone in the poll with an address, in the poll's language, counted against the daily email limit.
- **Templates (7):** New note opens a picker: Blank, Agenda, Minutes, Directions, Party plan, Retro (built in, English + German) and my own.
  ⋯ → Save as template stores the note (title + text) as a preset with `data = { scope: 'note', notes: [{ title, body }] }` (my own templates
  are listed in the picker, × deletes one); poll and question preset pickers ignore them.
- **Version history (5):** editors: header ⟲ opens History: Now and earlier versions (who, when, lines added / removed); one opens a
  comparison with the current text (removed lines red, added green) and **Restore** (saves that text as a new change; the text before it is kept as a version).
  A version is kept when someone saves over another person's change or over a change older than 10 minutes (and before a restore); the last 30 per note.
- **Comments (6):** select text in a note → **Comment** (signed in and allowed in the poll's chat by the invited-only rule; guests read only).
  The passage is highlighted (first match of the quoted text; a quote that is no longer in the text shows as “text changed”). Header 💬 (count of
  open threads) opens the comments: quote, who, when, text, replies, Reply, Resolve / Reopen (author, or cap `edit`), Delete (author, or cap `manage`);
  “Show resolved”. A press on highlighted text opens its thread. Note cards show the open count.
- **Preview / Edit:** editors get an eye button in the note header (Preview): the note shows as readers see it (no toolbar, title and
  text not editable, links open in a new tab, a press on highlighted text opens its comment thread); a pencil **Edit** button switches back.
  The choice is kept on the device (localStorage `dxLock` = `1` / `0`, `DX.lock`); a note just created (`DX.fresh`) always opens for writing.
  Switching keeps the text not yet saved (it still saves by itself) and the scroll position.

### API (writing tools)
- `GET …/notes/:nid/versions` (cap `edit`) → `{ versions: [{ id, at, by, title, adds, dels }], cur: { adds, dels } }`; `GET …/versions/:vid` → `{ version: { id, at, by, title, body } }`.
  `PUT …/notes/:nid { …, snap: true }` keeps the text before as a version whatever its age.
- `GET …/notes/:nid/comments` (read access) → `{ comments: [{ id, parent, by, mine, quote, body, at, resolved }], can: { write, resolve, del } }`;
  `POST …/comments { quote?, body, parent? }`; `PATCH …/comments/:cid { resolved }`; `DELETE …/comments/:cid` (with its replies).
  Limits: quote ≤ 300, text 1–2000 characters, 300 comments per note. `GET …/notes` adds `cmts` (open threads) per note.
- `POST …/notes/:nid/send` (cap `manage`) → `{ sent }`.

### Data (writing tools)
0049: `note_versions (id, note_id, poll_id, title, body, user_id, at, adds, dels)`, `note_comments (id, note_id, poll_id, parent_id, user_id,
quote, body, resolved_at, resolved_by, created_at)`. Both go with their note and poll. Export: versions and comments I wrote. Account deletion:
my comments (and replies to them) are deleted everywhere; versions in others' polls stay without my id (like notes), and
`resolved_by` is cleared. Described in `renderPrivacy`.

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
- [x] Browser: every toolbar style (Heading 1–6 each saved as `#`–`######`, the `##### ` shortcut) and list, joining lines, table changes, pasting, refusing `javascript:` links, move and delete.
- [x] Browser: editing one block leaves the others byte-identical; every other block and preset note renders the same after being written again.
- [x] Browser: a guest reads the note full screen, without toolbar or editable text.
- [x] No horizontal scrolling at 375 px; German text fits; light and dark mode.
- [x] Outline lists the headings, jumps to one, folds a section without changing the saved Markdown; words / tasks counted; on phones as a sheet.
- [x] Info / Tip / Warning boxes from + save as `> [!NOTE]` / `> [!TIP]` / `> [!WARNING]`, render again the same, and toggle back to text.
- [x] Ctrl/⌘ + F finds and counts matches, next / previous, Esc closes; Download gives the Markdown; print layout hides the app.
- [x] Email to everyone: `manage` only (403 for editors), sends to participants with an address, counts against the daily limit.
- [x] New note from the Agenda template starts with its headings; Save as template shows up in the picker and not in the poll preset picker.
- [x] Versions: a save over another person's change keeps the old text; same person within 10 min doesn't; `snap` does; max 30; editors only (403 otherwise); Compare + Restore in the page.
- [x] Comments: a signed-in participant comments on selected text, replies, resolves; guests 403 on write and can read; delete by author / manage only; the passage is highlighted.
- [x] Versions and comments: deleted with the note and the poll, in the export; on account deletion comments are deleted, versions unlinked.
- [x] Preview: an editor's note turns read-only (no toolbar, links open), the text doesn't change, the choice is kept when the note is opened again, Edit switches back, a new note opens for writing.
- [x] All of it at 375 px in German without overflow; light and dark.

## Constitution check
- Free plan: one GET when the tab opens; R2 stays off (and capped under the free 10 GB when turned on).
- No dependencies: the Markdown renderer, writer and editor are plain JS in the page.
- Privacy: new tables in `USER_DATA`; privacy policy updated; nothing sent to a new outside service.
- Security: Markdown escaped before formatting, links limited to http(s) / mailto; files served sandboxed with nosniff.
