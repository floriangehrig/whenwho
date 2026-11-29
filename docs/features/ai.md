# AI features

Fill with AI, generate a poll, the help assistant (Workers AI, shared daily caps).

- **Fill with AI** (✨ in My answer): `POST /api/polls/:id/instances/:iid/fill-text` `{ text }` sends the text to
  Workers AI (binding `AI`, model `AI_MODEL`), which returns rules; the Worker expands them to `{ rules: [{ dates, hs, he, st }] }`
  and the page paints them onto the answer as a hand edit (Undo). Nothing is stored. Voice = the keyboard's own dictation
  (no mic button of our own). Same access checks as answering; `AI_PER_DAY` fills per account / IP per day (`login_attempts`, kind `ai`).
  Without the `AI` binding `GET /api/config` says `aiFill: false` and the button is hidden.
- **Generate a poll with AI** (✨ Describe it next to Start from on the New poll page, `CONFIG.aiFill`): `POST /api/polls/generate-text` `{ text }`
  (signed out too, by IP) sends only the text to Workers AI (`pollFromText`, `POLLGEN_SCHEMA`) and returns `{ data, startDate? }`, `data` in a
  preset's shape (checked by `presetData`; questions via the shared `aiQuestions`, in one questionnaire when the model names one). The page fills
  the form with `applyPreset` (Undo restores the snapshot); nothing is created or stored. Shares the `AI_PER_DAY` cap.
- **Change it** (every ✨ AI box): after the first result the box shows what was asked so far (`aiAsked`) and a one-line follow-up
  (`aiChangeRow`, "also ask who brings snacks") instead of the big text field; **New description** goes back to it. The follow-up sends
  `{ text, draft }`: the current state as it is now, hand edits included. The Worker checks it (`aiDraftIn`, max 12 KB, never stored),
  turns it into the model's own answer shape (`pollGenDraft` for the New poll form, `qgenOf` for questions, `suggestDraft` for Quick Suggest)
  and sends it with the change (`aiChange`); the answer is checked like a first answer. Each step counts toward `AI_PER_DAY`;
  Undo steps back one result at a time. New poll: settings the AI doesn't set (switches, password, picture, meeting questions, round timing)
  stay as they are. Fill with AI needs no draft: the follow-up is painted on top of the answer as it is.
- **Help assistant** (page + Worker, nothing stored): the app bar's ? (`tourButton`) is a menu **Ask for help** · **Take the tour** (just one when only
  one applies; also in the account menu). `helpOpen` (dialog `#helpdlg`, classes `hx-*`, history in sessionStorage `help`) sends the last 8 turns and
  the page kind (`helpPage`) to `POST /api/help`; the Worker answers from `HELP_DOC` (a plain-words guide to the site: **update it when you add a
  main feature**) via Workers AI and may name one place to open (`show`, `HELP_SHOW`; the page's **Show me** button, `helpShow` / `helpCan`).
  Own daily cap `HELP_PER_DAY` (40, `login_attempts` kind `help`). `GET /api/config` sends `help`.
