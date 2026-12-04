---
paths:
  - "backend/**/accounting/*transaction*"
  - "backend/**/transaction_processor/**"
  - "backend/**/accounting/*posting*"
  - "backend/**/accounting/*ledger*"
  - "backend/**/accounting/*exchange_rate*"
  - "backend/**/accounting/*summary*"
  - "backend/app/utils/**"
---

# backend: ledger

## Transactions and postings

A transaction is a header with two postings, the debit negative and the credit positive, whose base amounts sum to zero; an exchange difference adds two postings of amount 0 that keep that sum. The header repeats the size in `base_currency_amount`, so the list sorts and filters and the summary sums without joining the postings. A CHECK cannot read another table, so the deferred constraint trigger `transaction_valuation` keeps a transaction fully valued or fully unvalued, comparing the header with its postings at commit.

The list filter groups the requested accounts by kind: accounts of one kind match either side with OR and the kinds combine with AND, which the client's separate account, category and income source filters rely on. An account id that is not the user's lists nothing, since dropping it would lift its kind's condition and widen the list; a location id that is not the user's is dropped, since that only narrows it. Ties break by creation time and then id, so an ordinary edit keeps its row's place.

## Movements

A movement carries no type: the type follows from the kinds of its two accounts, which are read without a lock, since a kind never changes. An update replaces the transaction in place and keeps its id, so the client's link stays valid; a change of type is a delete and a new transaction. The update first reverses the old postings and prepares the new ones on the ledger without the transaction, exactly as a create would, and a new `entry_order` puts the edited transaction last on its date, as a new one is.

A base amount that the backend derives is refused when the request sends it, rather than silently ignored: an expense's and a transfer's come from the debited account's rate, an income's from its side in the base currency, and an adjustment's from an account that has a rate.

## Valuation

A rate is never stored: it is `balance / base_balance` of a money account, the only kind that caches sums, since the other kinds post in several currencies. A debit is valued at the account's average rate at the sums on its own date, not at the cache, so a back-dated expense from an account that is empty today is valued as the account stood then. A valued amount is at least one smallest unit, since an amount must be positive. An emptied account loses its rate.

A transfer from an account without a rate is refused, since a transfer into the base currency derives its amount from the debit's base amount.

## Unvalued expenses

The cost of spending on a new foreign-currency credit card in the base currency is known only when the card is repaid. So an expense from an account without a rate is stored unvalued, and the next credit that brings its own base amount, an adjustment excepted, values every expense waiting before it at that credit's rate, oldest first. A walk starts no later than the first expense that waits or was valued on its date or later, so a later credit reaches them, and deleting the credit that valued them makes them wait again. The rate at the running sums leaves the waiting debits out, since their amounts are in the balance but not in the base value; otherwise an adjustment that gives such an account a rate would value the next debit at the whole debt's rate.

## Estimates

An estimate of an unvalued amount at today's market rate is computed on read and never stored. A write answers no estimate, so no outbound call happens while its transaction holds locks. A summary total is null when any part has no rate, so it is never a partial sum. The market rates are cached in process; the attempt time is set before the request goes out, so concurrent requests at expiry make one call, and a provider that fails changes nothing. The provider's terms ask for a link to it wherever its rates are shown, which is the frontend's to show.

## Exchange differences

Repaying a debt at another rate than the one it was valued at would leave a base value on an account whose balance is 0: a EUR card at -600 EUR worth -660 USD, repaid by 600 EUR bought for 650 USD, would end at 0 EUR and -10 USD, off the summary total and with no rate. So a credit that takes an account from 0 or less to 0 or more posts the difference inside its own transaction against the EQUITY account, and the walk keeps that difference current. An adjustment keeps the rate and gets none.

## Recalculation

Valuation follows the transaction dates, not the order of entry; `entry_order` orders one date. The walk starts from the cached sums less the postings it is about to walk, not from a sum of the earlier postings, so a cache with no postings behind it keeps its opening value. A debit that finds no rate keeps its stored base amount, and an expense waits, so a back-dated debit or the deletion of the credit that funded it is never refused. When a transfer's base amount changes, a receiving account in the base currency takes it as its amount too, since such an account keeps `balance` equal to `base_balance`. A change only moves to later postings, so the walk ends. A walk that changes the cache of a deleted account is refused and rolled back: the user restores the account first; one that empties a deleted account outside the base currency again leaves its cache unchanged and passes. The processor reads the transaction again after the walk, so its answer shows the recalculated amounts.

A transaction write (the processors' create, update and delete), an import run and a merge lock all of the user's money accounts in id order before anything else, whatever their status, since a walk can reach a deleted account through an old transfer. So two requests of one user cannot deadlock or walk one account at once. An account delete locks only the active money accounts, in the same order, since it counts them to keep the last one.

## Batch writes

An import can use `TransactionProcessor.add` for each row and pass the merged earliest account dates to one `recalculate_accounts` call. The caller keeps all writes and the final walk in one database transaction so a walk that changes a deleted account's cache rolls back the whole batch and reports that account's id. Deferring the walk avoids revaluing the same history after each row.

Each row uses `get_balances_at_date` on the postings written so far. Transfers check for a rate and adjustments decide whether to take a supplied base amount before the final walk can revalue later postings. The walk revalues debits against the final postings and applies the usual fallback when a rate is missing, including leaving a transfer or adjustment's stored amount in place.

## Balance adjustments

An adjustment posts the user's correction against the EQUITY account, so it is neither income nor expense and reports that sum those two leave it out. It keeps the account's rate when the account has one; an account without a rate takes the base amount from the request, which covers the starting balance of a credit card. Its account never changes on update. The account read with a date answers the sums the processor decides by, which leave out the expenses still waiting on that date, so it is not the balance the account had then.

## Summary

Every base balance is rounded to the minor units of the base currency, and the summary sums the same rounded values, so its total always equals the sum of the balances the client shows. The backend works in UTC; time zones belong to the frontend, which sends the month when the user's local month differs.
