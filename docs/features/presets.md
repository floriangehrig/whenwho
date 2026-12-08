# Presets

Saved starting points for new polls and question presets.

- **Presets** (`poll_presets`, 0025): saved starting points for new polls, per account (max 50): `data` = the New poll body without
  dates or password (`days` = length of a one-off range) plus `questions` (links reset by `presetQuestions`: meetings → whole poll,
  after-meeting ones kept, `people` → everyone). `GET|POST /api/me/presets` (POST with a name you already use replaces it),
  `PATCH|DELETE /api/me/presets/:id` (PATCH `{ folder }` moves one to another group). `POST /api/polls` takes `questions` for the first round.
  Built-in presets: `builtinPresets()` (about 20, each with fitting questions; built with the `QB` helpers, `QB.todo` = a to-do list, `QB.pack` = a packing list with Everyone items, see [todos](todos.md)), grouped by `PRESET_CATS`;
  my own are grouped by `data.folder` (empty = My presets). The New poll page starts with two tiles (`.prs-tiles`): **From a preset** (`#prsBtn`) opens the picker and, with AI on, **Describe it** (`#npAiBtn`) opens the AI box below; the preset tile
  (`prsOpen`, dialog `#psdlg`, classes `ps-*`: search, group chips, collapsible groups in localStorage `prsc`, tap a row to preview its
  questions, Use / double-click / Enter; ⋯ Rename / Move to group / Delete on mine) and **Save as preset** (name + group); Settings has a
  Save as preset row (`presetFromPoll`).
  The Save dialog has an **Include questions** switch (off = settings only); the picker's **Without questions** uses a preset's settings only.
  **Question presets**: same table, `data = { scope: 'questions', questions, icon?, folder? }` (no settings; `presetData` validates only
  the questions). Saved from a questionnaire's or question's ⋯ menu or Ask ▾ → Save all as preset (`qPresetData`); Ask ▾ → From a preset
  opens the picker with `ctx.mode = 'questions'` (every preset with questions, built-in too) and `qPresetAdd` adds them with fresh ids
  (`qFromPreset`). In poll mode the picker hides question presets.
- **Note templates** (`data.notes`, up to 10 `{ title, body }`, checked like Docs notes by `noteTemplates` in `src/notes.js`): `POST /api/polls { notes }`
  creates them as the new poll's first Docs notes (by the owner, in order). Almost every built-in preset has one or two (agenda, packing list,
  trip plan, setlist…; `N(title, body)`, Markdown, English + German) and most have a to-do list (who brings what, tasks with people needed).
  The picker's preview lists the note titles (📄) and the summary counts them; on the New poll page they show under the questions
  (`NP.notes`, × drops them). Settings → Save as preset loads the poll's notes and saves them too.
- Tests: `test/notes.test.js` (note templates in presets), `e2e/preset-notes.spec.mjs` (every built-in preset passes the Worker's checks in
  English and German; Weekend trip creates its notes and to-dos with slots).
