# Costs (split the costs)

"Who paid what, and who owes whom?" The **Costs** tab of a poll lists what people paid for the group, splits each cost among
the people it was for, and shows the fewest payments that make everyone even ("Chloe → Ben €53.10").
when-who **only keeps track**: no money moves through it, and there is no payment provider. Mockup: `docs/mockups/split-costs.html` (option B).

## Data (`migrations/0050_expenses.sql`)
Table `expenses`, one row per cost or recorded payment:

| Column | Meaning |
|---|---|
| `id`, `poll_id` | |
| `instance_id` | the round it was entered in (series); `NULL` = the whole poll. Deleting a round sets it to `NULL` |
| `kind` | `cost`, or `pay`: a settle-up payment from `paid_by` to the one person in `split` |
| `title` | what for, 1–120 characters (empty for `pay`) |
| `amount`, `currency` | integer in the currency's minor unit (cents), 1–100,000,000; ISO code (`EUR`) |
| `paid_by` | participant id |
| `mode` | `equal` · `shares` (weights 1–100) · `exact` (amounts that add up to `amount`) |
| `split` | JSON `[{ p: participant id, w?: weight or amount }]`, up to 200 people |
| `spent_on` | optional date `YYYY-MM-DD` |
| `created_by` | participant id of who entered it |

## Money maths (`src/costs.js`, pure functions, tested)
- `sharesOf(cost)`: per person. `equal` / `shares` split by weight; the cents that don't divide go one each to the largest
  remainders (ties: participant id order), so shares always add up to the amount. A `pay` row is all the receiver's.
- `balancesOf(costs)`: per currency, paid minus share. Each currency sums to 0. Currencies are never converted.
- `settleUp(balances)`: first pairs people who owe exactly what someone else gets, then matches the biggest debt with the
  biggest credit. At most people − 1 payments per currency.

## API (`/api/polls/:id/costs`, `costsRoute`, helpers `COST_HELPERS`)
| Call | Returns / does |
|---|---|
| `GET …/costs?rid=` | `{ costs, people: [{ id, name, account }], rids: { responseId: pid }, balances, settle: [{ from, to, amount, currency }], me, can, editor }` |
| `POST …/costs` | `{ rid?, kind?, title, amount, currency, paidBy, mode, split, on?, round? }` → `{ cost }` (201). Fires `cost_added` |
| `PUT …/costs/:cid` | same fields → `{ cost }` |
| `DELETE …/costs/:cid?rid=` | `{ ok }` |

`GET /api/polls/:id` carries `costs: { n }` (number of `cost` rows).

## Permissions
- **Who I am** (`callerPart`): my account's participant row, my personal link (`x-person-key`), or a guest answer I hold the
  edit key of (`rid` + `x-edit-key`). Reading follows the poll (password, invited-only).
- **Add:** organisers (cap `edit`), and anyone who is in the poll. A guest who hasn't answered gets 403 `cost_who`
  ("Answer the poll first"). Non-organisers can record a payment only when they pay or receive it.
- **Change / delete:** organisers any row; others the rows they entered or paid. The receiver of a payment may delete it too.
- **Polls that hide answers** (`hide_results`): non-organisers see only the costs they paid or are in, their own balance and
  their own payments, and only organisers add costs.

## Page (`public/index.html`, `costs*` functions)
- Tab `costs` (coin icon) in `pollTabList()`. Organisers always see it; others once there is a cost or once they answered
  (`P.myResp`). `?tab=costs` opens it (also from the bell and push).
- **Header**: the ⓘ tip ("only keeps track … no money is moved") and **Add**. Below it, chips for the total, the number of people, and
  "You owe / You get". With several currencies, one chip each.
- **Settle up**: one row per suggested payment, mine highlighted. ✓ records it as a `pay` row (icon only on phones).
- **Balances**: a +/− bar per person (green gets money back, red owes).
- **Spending**: newest first, with what it means for me (+/−). Payments show as "Anna paid Ben". Tap a row to edit it.
  For series, an "All rounds / This round" switch.
- **CSV** download (built in the page).
- **Add / edit sheet** (`dialog.dlg`, a bottom sheet on phones):
  - amount (decimal comma or point), currency (last used, saved as `costCur`), what for, paid by, date;
  - split Equally / Shares / Exact over a people list with checkboxes.
  - Pre-selected people: the latest confirmed meeting's people. Its `participants` are response ids, mapped with `rids`; for
    `all` meetings, everyone who said yes to its slot. With no meeting, everyone who answered this round; otherwise everyone.
- Removed people show as "Former member".
- The trip / holiday poll presets no longer carry a hand-filled "Costs" table in their notes: one line points to this tab.

## Shared kitty
Money put in upfront ("everyone puts €75 in") that costs are paid from; what's left is shared out at the end, a shortfall is topped up.
Still bookkeeping only. No migration: the reserved id `KITTY = 'kitty'` stands where a participant id goes.
- **Put in:** `kind = 'in'`, `paid_by` = who put it in, `split = [{ p: 'kitty', w: amount }]`, `title = ''`, mode `exact`.
  `POST …/costs { kind: 'in', amount, currency, each: [pid…] }` adds one row per person in one batch (≤ `SPLIT_MAX`, no duplicates).
- **Paid from the kitty:** a normal cost with `paidBy: 'kitty'` (cash straight out of the kitty). The kitty can't take a share of a cost,
  nor pay an `in` row.
- **From the kitty first** (the usual case: someone pays with their own card): a cost paid by a person carries `{ p: 'kitty', c: X }`
  in its split (`coverOf`, 1 ≤ X ≤ amount, at most one, never with `paidBy: 'kitty'`, at least one person beside it). Whoever paid takes X
  back out of the kitty right away: `balancesOf` adds X to the kitty and takes X off the payer. It is not a share: the whole amount is
  still split among the people (an exact split adds up to the amount without X), and only the rest (amount − X) shows in Settle up.
  The sheet has a **From the kitty first** switch under Paid by once there is a kitty in that currency; it is on while the kitty has money
  left and sends X = min(amount, what's left) (when editing, the cost's own X counts as left). The text under it says what comes back
  from the kitty and what goes via Settle up, or that the kitty is empty. List rows read "Anna · €60.00 from the kitty".
- **Payments:** a `pay` row may go from or to the kitty (sharing out / topping up), never kitty → kitty.
- The maths is unchanged: `sharesOf` treats `in` like `pay`; the kitty is one more party in `balancesOf` / `settleUp`.
  Kitty balance < 0 = money left in it (settle-up: kitty → people), > 0 = overspent (people → kitty).
- Permissions: non-organisers put in only for themselves (403 "Only organisers can record what others put in") and record kitty
  payments only to or from themselves. No `cost_added` event for `in`; `costs.n` counts only `cost` rows.
- Hidden answers: others still see the kitty's balance (`balances[cur].kitty`) next to their own.
- Page (`ckKitty`, `ckKittyRow`, `KITTY`): a **Kitty** section above Settle up once any kitty row exists: put in / spent, the big
  "left" (or red "short") figure, a spent bar, contributor chips, a **Put in** button (`data-ck="in"`), and the kitty's settle rows
  under "Share out what's left" / "Top up" (its side shows only a coin tile). Settle up lists only people-to-people payments.
  Balances leave the kitty out. The sheet of a new entry has a **Cost · Into the kitty** switch; organisers tick several people with
  an amount per person (sent as `each`), others pick themselves. "Kitty (€x left)" is the first Paid by / From option once a kitty
  exists. List rows: "Anna → Kitty" with a coin tile; CSV gets a Kitty column.

## Data rights
- `USER_DATA.expenses`: the export includes costs I paid, entered or am in. Account deletion deletes the ones I paid or entered.
  My shares in other people's costs stay: a participant id, no name. With "keep anonymously" my participant row is unlinked
  first, so my costs stay too (other people's balances depend on them).
- Removing a person with their answers (guest "delete my data in this poll", Leave poll, the organiser's "delete answers") deletes the costs
  they paid or entered. Without answers they stay ("Former member"). Guest data by email: exported and deleted.
- Merging people moves `paid_by`, `created_by` and places in splits (`costMergeStmts`).
- Deleting the poll deletes its costs (`pollDeleteStmts`). Privacy policy: the "Costs" bullet.

## i18n
Every string goes through `t()` with German in `germanText()`. Amounts use `Intl.NumberFormat(LOC, { style: 'currency' })`.
Event text: `evText` `cost_added` ("Anna added a cost: Groceries (€54.40)").

## Acceptance criteria (tests: `test/costs.test.js`, `e2e/costs.spec.mjs`)
1. Equal / shares / exact splits always add up to the amount; balances per currency sum to 0.
2. Settle-up uses at most people − 1 payments, and recording them makes every balance 0.
3. The owner adds a cost; balances, settle-up and `costs.n` on the poll follow.
4. A guest adds their own cost with their answer's edit key; without one it's 403 `cost_who`.
5. Bad amount, currency, people, duplicates and exact totals that don't add up are refused.
6. Non-organisers change only their own costs; organisers change any.
7. In a poll that hides answers, others see only their own costs and can't add.
8. Merging people moves their costs; deleting the poll deletes them; a guest deleting their data deletes theirs.
9. Account export includes my costs; deletion removes them, or keeps them with "keep anonymously".
10. On the page: open Costs, add two costs, see the settle-up row, mark it paid, and settle-up is empty. No console errors.
11. Kitty maths: leftover settles kitty → people, overspend people → kitty, and recording those payments zeroes everyone.
12. `each` adds one `in` row per person; a cost paid from the kitty shows in balances; `costs.n` ignores `in`.
13. The kitty is refused as a share in a cost's split, as an `in` payer and on both sides of a payment; non-organisers put in only for themselves.
14. In a poll that hides answers, others see the kitty's balance.
15. On the page (English desktop, German phone light + dark): everyone puts 30 in, Olga adds a 60 dinner without touching Paid by,
    "From the kitty first" is on by default, the card shows 30 left, sharing it out leaves 0 and everyone even, nothing spills sideways at 375 px.
16. From the kitty first: a cost a person paid with X from the kitty adds X to the kitty's balance and takes it off the payer; shares are
    unchanged; X above the amount, a cover without people or on a kitty-paid cost is refused.
