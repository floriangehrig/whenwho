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
- Put explanations in ⓘ tips (`tip()`), not in help paragraphs on the page.
- Wording is short and plain, in sentence case. Every string goes through `t()` and gets a German entry in `germanText()`.
- Escape all user content with `esc()`.

## Before calling UI done
- Check it at phone width (375 px) and desktop width, in light and dark mode.
- Check that the gaps between blocks follow the rules above, and that the German text fits.
