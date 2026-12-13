# Design conventions

The look and feel every screen should share. Check new UI against this list before you call it done.

## Tokens (the only source of colours, spacing and shape)
- All tokens live in the `:root` block at the top of `public/index.html`, with dark overrides right below it.
- **Colours:** `--brand*`, `--accent*`, `--bg`, `--card`, `--sunken`, `--ink`, `--ink-2`, `--muted`, `--line`, `--line-strong`, `--empty`.
- **Answer colours:** `--yes*`, `--maybe*`, `--ifn*` (if needed), `--no*`.
- **Spacing:** `--s1` … `--s6` (4 / 8 / 12 / 16 / 24 / 32 px). **Radius:** `--r-sm`, `--r`, `--r-lg`. **Shadows:** `--shadow-sm`, `--shadow`, `--shadow-pop`. **Focus:** `--ring`.
- Use `color-mix(in srgb, var(--x) N%, …)` for tints instead of a new hex value.
- **No new raw hex colours** and no new inline `style=` for colour or spacing. If a value is missing, add a token in both light and dark mode.
  This is enforced: `scripts/check-style.mjs` (part of `npm run check`) caps the counts outside the `:root` blocks at `scripts/style-baseline.json`.
  When you replace old raw values with tokens, lower the cap with `node scripts/check-style.mjs --update`.
- Every screen must work in light and dark mode.

## Layout
- Stacked blocks (notices, cards, sections) never touch: leave at least a `--s3` gap between them.
- Divider lines (`.card-h`, section borders) get about as much space below as above, at least `--s4`.
- Phones first: dialogs with a grab bar are bottom sheets (`dialog.dlg`, swipe to close). There must be no horizontal scrolling at 375 px width.

## Controls and text
- Icon-first, compact controls that fit in one row: chips (`.chip`), segmented controls (`.seg`), ⋯ menus, collapsible cards (`hsCard`).
- Sections that fold use `hsCard` (home) / `pSec` (poll tabs): icon tile, title, count, summary when folded. Inside, rows with hairlines instead of boxes in boxes.
  Text levels: section 17 px, item 15 px, details 13 px. Blue = action, selected or next; amber = needs you.
- Inside a Settings section: `setHead` (icon, title, ⓘ, pill) above a row list: `.mrows` with `srow()` for single settings, `.mqt` for items that fold out one at a time.
- Put explanations in ⓘ tips (`tip()`), not in help paragraphs on the page.
  Only where they tell something the label, hint or control doesn't: privacy, who sees it, a side effect, a gesture. No ⓘ that repeats its label.
  Closed bubbles are `display:none`, so they never widen the page; `fitTip` keeps open ones inside the screen.
- Wording is short and plain, in sentence case. Every string goes through `t()` and gets a German entry in `germanText()`.
- Escape all user content with `esc()`.

## Motion
- **Tokens:** `--m1` (hover / press, .12s), `--m2` (tabs, menus, .2s), `--m3` (folds, sheets, .28s), `--ease`, `--spring` (pops). In JS: `MO`.
- **Helpers** (next to `swReduce`): `moOff()` is the one reduced-motion check; `moRun` (one running animation per element), `moSlide` (pane slides in by
  direction), `moGrid` (month / week pagers), `moFlip` (rows glide to their new places; `qFlip` uses it). Markers of `.atabs`, `.htabs` and `.seg` glide by themselves.
- **Rule:** start an animation in the click handler, never in a render function, so refreshes and redraws stay still. Nothing waits for an animation.
- **Sliding:** what opens slides down (`--m3`), what closes slides up (`--m2`), and what is below moves along. Clipped with `overflow:clip` only while it runs.
  `moDown` slides a new part in; `moGhost` slides a copy of a removed or hidden part up (no ids, `data-*` or names, `inert`, `aria-hidden`), then removes it.
  Folds re-rendered by their click go in `MO_FOLDS` (toggle → its body), parts that grow or shrink in place in `MO_GROW` (toggle → box); both are read
  before the click's handlers and compared one frame later. `<details>` sections (not `.dd` menus) slide by their own height; the close removes `open` at
  its end and a second tap turns it round. Collapse all / Expand all start the cards 30 ms apart (`hsAllSet`). The save bar slides up when it comes back.
- **Dialogs** (`.dlg`, not `.docdlg`): CSS only, so every open and close is covered. Phones slide up as a sheet, wider screens grow from 97 %; they leave the same
  way (needs `overlay`, so no exit where it's missing). `translate` / `scale`, never `transform` (swipe-to-close sets that); `.mo-now` turns the exit off after a swipe.
- **Menus** (`details.dd`) pop out of their button (140 ms) when a tap opens them. Redraws that may run while a menu is open keep it open with `ddKeep(el)`.
- **Day panel:** closing it by a tap or Escape slides a copy away (`moDayOut`): down off the screen on phones, up in place on wider screens. Not after a swipe.
- A `<details>` section that is sliding closed stays open when something inside it gets focus (Save showing a field with a problem).
- **Feedback:** `moPop` (a short pop), `moDraw` (a stroked icon draws itself), `moConfetti(el)` (24 pieces in `--accent` / `--yes` / `--maybe` / `--ifn`,
  ~1 s, removed after). Used for: the one day or hour a tap marked (`moCell`, not each cell of a drag); Send (icon flies off, the status check draws, confetti
  on the first answer of a round); confetti when a poll is created and when meetings are scheduled (not for a vote); Results bars grow once per page
  (`moBars`); question bars grow from their old to their new width after a vote or Send (found again by question:option); a ticked to-do's ring pops and
  its check draws; a home tab number pops when it changes, not while its data is loading; a new chat message rises in and a new or higher reaction pops
  (`moChatNew`, not on the chat's first draw); the theme icon turns in.
- Sideways moves are at most 12 px (no sideways scroll on phones). A transform on a pane re-anchors `position:fixed` children: fade only while `body.dsheet`.

## Before calling UI done
- Check it at phone width (375 px) and desktop width, in light and dark mode.
- Check that the gaps between blocks follow the rules above, and that the German text fits.
