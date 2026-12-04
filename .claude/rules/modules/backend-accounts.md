---
paths:
  - "backend/**/accounting/*account*"
  - "backend/**/accounting/*location*"
  - "backend/**/accounting/*currenc*"
  - "backend/**/accounting/*dictionar*"
  - "backend/**/transaction_processor/**"
---

# backend: accounts, locations and currencies

## Currencies

`currencies` belongs to no user, and its key is the ISO 4217 code, so it is the one table whose key is not a UUIDv7. It holds only the codes open.er-api.com quotes, so every currency the app offers has a market rate for the estimates. Every currency field is a foreign key to it, so the OpenAPI schema lists no values and the client reads them from the dictionary; the service checks a code before writing it, so an unknown one answers 404 rather than a foreign key violation. An amount with more decimals than its currency's minor units is refused, not rounded, since rounding would store another amount than the user entered. The test schema is built from the models, so the `engine` fixture inserts the currency rows the tests use.

## Ledger accounts

Everything money moves between is an account with a `kind`. A money account (ASSET) is a debt while its balance is below zero: the ledger tells debt from savings by the signed balance, so every money account can cross zero. LIABILITY was folded into ASSET rather than into a new kind, because the previous backend keeps serving while the revision runs and could not read a value it does not know. Only money accounts have a currency and a color, the color only tells them apart. The EQUITY account is never created, edited, deleted or restored through the API. A kind has no label: the client shows the user-defined type of a money account or category instead. Category purpose stays nullable in storage so the previous backend can still create accounts between migration and replacement; a legacy category reads as Personal.

A composite foreign key keeps one user's account from referencing another user's classification after a merge.

## Deleted accounts and locations

Every delete is a soft delete that answers the deleted object, so the client can update its cache and offer an undo without another request. A deleted account or location still answers by id, so a past transaction can show it and offer to restore it.

A money account can be deleted only with a zero balance and never as the user's last active one; both checks run under one lock of all the user's active money accounts in id order, the order the processors use, so two concurrent deletes cannot remove the last two or deadlock. A zero balance can keep a base value that a transaction's deletion left; the delete writes it off against the EQUITY account first, so the summary total keeps it.

A transaction that touches a deleted account can be neither created, updated nor deleted until the account is restored: it would change the balance of an account the user cannot see.

Names are unique among the active rows only, case-insensitively, per user-defined type for money accounts and per kind otherwise, so a deleted row frees its name and a former LIABILITY and an ASSET account of one name both survive the fold. A deleted row cannot be renamed, so a restore takes an optional new name in the same update as its status, and the row is never active under a taken name.
