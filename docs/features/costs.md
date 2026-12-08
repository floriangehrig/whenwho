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
