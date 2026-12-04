---
paths:
  - "frontend/**"
---

# frontend

This file holds the decisions the code cannot state and their reasons. What a screen shows and does is stated by its components and their tests, and is not repeated here.

## Composition across features

Features do not import each other (`.claude/rules/react.md` **Structure**), so everything that needs two of them lives in `src/app/`: a route module or the app layout reads one feature's query and passes the result into another feature's component as props, including the query keys a delete or a save must invalidate. A picker creates its entry with a form the route passes in, for the same reason.

## Session

The rules are in `SECURITY.md` and `.claude/rules/react.md` **Auth and Security**. Both callback URLs, `/auth/callback` and `/auth/link-callback`, must be in the backend's `ALLOWED_REDIRECT_URIS`.

## Server data

- Queries poll while the tab is visible and refetch when it is shown again, since the same user may change the data from another device. Polling is off where a refetch would disturb the user: the static dictionaries, the currencies by recent use, which would reorder a list being read, and the read for an edit form's saved date, which would restart the amount being edited.
- The transaction feed polls only while its list is at the top, because a refetch of loaded pages under a scrolled list would move the rows being read.
- A query that keeps failing shows its error notification once until it loads again, so polling does not repeat it.
- Every transaction mutation invalidates the feeds, the accounts, the summary and the read on a date, since any of them changes balances and rates. A merge invalidates every query, and an applied import every query outside the imports, since both write across every feature; the import queries stay, because `/current` no longer returns an applied import and the result screen would lose it.
- A running import is read every 2 seconds through a second observer that exists only while it runs, since the default interval would leave a finished run on the progress screen for up to half a minute.

## State in the URL

- Each search param is read and written by one module, which parses a typed value with Zod and drops an invalid one; a details param whose entity answers 404 is dropped too.
- On desktop the details show the top row while nothing is chosen, without writing the URL, so a shared link carries only what the user chose.
- The `entry` param, an entry opened from the transaction card, is a param of its own on every page, because `account` and `location` already hold the chosen entry of the catalog pages. It belongs to the transaction and the chosen entry it was opened under, so it is dropped when either changes, and closing it closes the transaction, since a phone shows them as one sheet. The From account shown beside a transaction is never written to the URL, so it neither takes a back link nor becomes an opened entry.
- On Home a phone has room for one sheet, so the param that comes later in the URL wins. An account opened from a type is `type_account`, so the transaction's card keeps its `entry`. Saved links keep working: Home redirects the former `account` param, and `/transactions/import` redirects to `/import`.
- The import screen keeps the shown import's id in the URL, since `/current` leaves out an applied import, whose result must survive a reload. Only the user's own actions write the `step` param. Without it an import opens on Match when its file has no file errors, so the File step is written as `step=file` rather than by dropping the param.
- The `transaction` param is left out of the feed's query key, so choosing a row does not refetch the list.

## One component at every width

A details view, a form and a filter panel are each one component that CSS turns from a bottom sheet on a phone into a panel, a dialog or a popover on desktop.

A route whose columns do not fit beside the full desktop menu at some widths states those ranges in its `handle`, and inside them the menu collapses to icons. Only the page knows how many columns it shows, so the layout cannot work the width out with CSS alone. Opening the full menu there is not stored, so a look at it on a narrow window does not change the choice a wide one keeps.

The transactions beside a catalog list are the stated exception, a secondary detail of the desktop: `hooks/use-is-desktop.ts` repeats the `--desktop` breakpoint of `styles/media.css` in script, because CSS can neither keep a hidden block from fetching its feed nor turn a link into text, so the two values change together. The widths at which further columns fit are sums of the tokens of those columns, the menu and the page gaps, so they change with them.

## Transaction feed

The Transactions section keeps the day it opened on, so paging stays consistent across midnight. A jump to a date anchors the feed with one query paging down and a second paging up, keeping the scroll position when rows are added above. The feed drops a transaction that a shifted page repeats. The feed beside a catalog list takes the arrow keys only while the focus is in it, and Left and Right only move the focus between the two lists, so reaching the feed does not change the chosen entry.

## Transaction forms

- `MovementForm` is keyed by its type, so switching the type starts the form afresh instead of carrying fields the new type does not have.
- An edit form adds the transaction's own accounts and location to the choices, since a deleted one is not in the lists.
- Whether an amount in the base currency is needed is decided by the backend's sums on the chosen date, not computed from the listed account; an edit asks without the edited transaction and keeps Save disabled while that read loads.

## Formats

One module per format, which every use goes through: `lib/format-money.ts` (the decimals of the currency's minor units, which only the backend's currencies give), `lib/format-date.ts`, `lib/amount-input.ts` (what may be typed as an amount, matching what the backend accepts) and `lib/account-colors.ts`.

## Boot screen and tests

`BootScreen` repeats the markup `frontend/index.html` shows in `#root` before any script loads, so the two change together. The Vitest setup stubs what jsdom lacks (`navigator.locks`, `IntersectionObserver`, a `matchMedia` that answers from the window's width, the scroll methods) and signs out after each test.
