---
paths:
  - "backend/**/transaction_import*.py"
  - "backend/**/accounting/test_transaction_import*.py"
---

# backend: transaction imports

Reviewed rows are stored separately from the ledger so an upload survives a reload without affecting balances. The file hash identifies repeated uploads while preserving the original row numbers and entered names for later matching.

Upload serializes replacement on the user row, including the first upload when there is no import row to lock. The partial unique index enforces one open import per user. Upload and discard both lock the import being changed so that a concurrent discard cannot cancel a replacement.

The preview runs as a FastAPI background task, because up to 10 000 rows take longer than a request may last behind the tunnel. It writes the import through the ledger's own processors and one recalculation inside a savepoint that is always rolled back, so the preview and the apply follow the same rules. The run holds the user's money account locks only while it writes: the transaction ends before the market rates for the estimates are fetched, so no outbound call holds them. It does not lock the import row, so review, decisions and discard answer 409 at once instead of waiting minutes for the lock.

The rows of a file are trusted, so only the ledger can make a row a duplicate: equal rows of one file are all imported, and each matching ledger transaction, newest first, covers one row, so a file with two equal rows against one ledger transaction offers one duplicate and imports the other row. A row matches a ledger transaction by type, date, both entities, amount and the currency of the debit, except that the money account of an expense or an income is left out when the import creates it: a file may name every spending account by one name, and an account that does not exist yet has no transactions, so only the category or income source, the amount and the currency can find its duplicates. A transfer or an adjustment still needs its existing accounts.

Ledger writes of a user (transaction create, update and delete, account delete and merge) are refused while an import of that user runs (`import_guard_service`), checked before they lock the money accounts. Without it, a write between the preview and the apply would change the balances the user confirmed. `TransactionProcessor.add` skips the check, because the run itself calls it.

The errors of a run are stored inside the preview and merged into the rows when read, not written to the rows. A processor's code can share its value with a file error code (`FIELD_REQUIRED`), so a stored run error could not be told apart from a file error, and changing the decisions clears the preview together with its errors. Readiness for a preview ignores the run's errors, so a preview can run again after the user fixes the ledger.

Nothing of a preview is ever committed, so a process that stops mid-run loses only the run: the lifespan returns every running import to review on startup. A database that cannot be reached at startup skips the recovery with a logged error instead of stopping the app, so the API schema check, which starts the backend without a database, can read the schema; a running import then waits for the next start. Any other error stops the startup.

Three rules have a stated exception for the background run, since it outlives the request. `run_preview`, `run_apply` and `recover_interrupted` open their own sessions and transactions through `session_maker`, and the runs open, roll back and release savepoints, because no request transaction exists for them (python.md **Database Access**). Their tests point `transaction_import_service.session_maker` at the test database, which changes where the code connects rather than what it does (python.md **Tests**). The preview and apply handlers schedule `run_preview` and `run_apply` on `BackgroundTasks` themselves after `start_preview` and `start_apply` return, because a task must start only after the request transaction commits the `PREVIEWING` or `APPLYING` status (python.md **Endpoints**).

A transfer row whose file To amount differs from the derived amount is still written in the preview, at the derived amount, so the balances show what the ledger would hold. The row's error blocks the apply, so a preview with that row is never confirmed as it is. When the recalculation is refused, the derived amounts are not revalued, so they are not compared with the file.

The apply repeats the preview's writes in one transaction and commits only when the result equals the confirmed preview, so the user gets exactly the balances they confirmed or a new preview to check. The comparison leaves out the estimates and the time of the preview: they follow today's market rate, which the ledger does not store, and fetching it inside the transaction would hold the locks during an outbound call. An import whose preview adds no transaction is not applied, since there is nothing to write and the result's dates would be empty.

A repeated apply call answers the import as it is and schedules another run, which the handler cannot tell apart. The run takes the user's money account locks before it reads the import again, so a second run waits for the first to commit and then finds the import no longer `APPLYING`. The import row itself stays unlocked for the same reason as in the preview. The run commits only when its own update finds the import still `APPLYING`, so a recovery or another run that changed the status meanwhile rolls the writes back instead of leaving transactions behind an import that says nothing was imported. The run reviews the rows again before it writes: a ledger change since the preview can unassign a row or make it an undecided duplicate, and then the run clears the preview and returns the import to review instead of writing rows the user never decided on.

`transactions.import_id` is set to null when its import is deleted, which happens when a merge deletes the other user together with its imports while moving its transactions; the transactions stay, and only the link to the deleted import goes.
