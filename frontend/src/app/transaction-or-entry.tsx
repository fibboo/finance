import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';

import { readSelectedAccountId } from '@/features/accounts/api/selected-account';
import {
  readLocationLinkId,
  readSelectedLocationId,
} from '@/features/locations/api/selected-location';
import {
  readSelectedTransactionId,
  readTransactionLinkId,
} from '@/features/transactions/api/selected-transaction';
import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import { readAdjustmentPosting } from '@/features/transactions/components/adjustment-values';
import { readFromAccount } from '@/features/transactions/components/movement-values';
import type { components } from '@/lib/api-schema';

import { SelectedAccountDetails } from './selected-account-details';
import {
  readSelectedEntry,
  type SelectedEntry,
  writeClosedEntry,
  writeSelectedEntry,
} from './selected-entry';
import { SelectedLocationDetails } from './selected-location-details';
import { SelectedTransactionDetails } from './selected-transaction-details';

type Transaction = components['schemas']['Transaction'];

const BACK_LABEL = 'Transaction';

type EntryOwner = Readonly<{
  transactionId: string | undefined;
  accountId: string | undefined;
  locationId: string | undefined;
}>;

type OpenedEntry = Readonly<{ entry: SelectedEntry; owner: EntryOwner }>;

function readEntryOwner(searchParams: URLSearchParams): EntryOwner {
  const entryOwner = {
    transactionId: readSelectedTransactionId(searchParams),
    accountId: readSelectedAccountId(searchParams),
    locationId: readSelectedLocationId(searchParams),
  };
  return entryOwner;
}

function isOtherOwner({
  owner,
  openedOwner,
}: Readonly<{ owner: EntryOwner; openedOwner: EntryOwner }>): boolean {
  const isOther =
    owner.transactionId !== openedOwner.transactionId ||
    owner.locationId !== openedOwner.locationId ||
    owner.accountId !== openedOwner.accountId;
  return isOther;
}

function isSameEntry({
  entry,
  otherEntry,
}: Readonly<{ entry: SelectedEntry | undefined; otherEntry: SelectedEntry | undefined }>): boolean {
  const isSame = entry?.kind === otherEntry?.kind && entry?.id === otherEntry?.id;
  return isSame;
}

function writeDroppedEntry(searchParams: URLSearchParams): URLSearchParams {
  const droppedSearchParams = writeSelectedEntry({ searchParams, entry: undefined });
  return droppedSearchParams;
}

function readFromAccountId(transaction: Readonly<Transaction>): string {
  const fromAccountId =
    transaction.transaction_type === 'ADJUSTMENT'
      ? readAdjustmentPosting(transaction).account.id
      : readFromAccount(transaction).id;
  return fromAccountId;
}

type TransactionOrEntryProps = Readonly<{
  baseCurrency: string;
  defaultTransactionId: string | undefined;
  isDefaultTransactionPending: boolean;
  omittedAccountIds: readonly string[] | undefined;
  omittedLocationIds: readonly string[] | undefined;
  accountCount: number | undefined;
  isEntryBeside: boolean;
}>;

export function TransactionOrEntry({
  baseCurrency,
  defaultTransactionId,
  isDefaultTransactionPending,
  omittedAccountIds,
  omittedLocationIds,
  accountCount,
  isEntryBeside,
}: TransactionOrEntryProps) {
  const [searchParams] = useSearchParams();
  const locationState: unknown = useLocation().state;
  const entry = readSelectedEntry(searchParams);
  const owner = readEntryOwner(searchParams);
  const [openedEntry, setOpenedEntry] = useState<OpenedEntry | undefined>(undefined);
  if (!isSameEntry({ entry, otherEntry: openedEntry?.entry })) {
    setOpenedEntry(entry === undefined ? undefined : { entry, owner });
  }

  const isEntryOfOtherOwner =
    openedEntry !== undefined &&
    isSameEntry({ entry, otherEntry: openedEntry.entry }) &&
    isOtherOwner({ owner, openedOwner: openedEntry.owner });
  const shownEntry = isEntryOfOtherOwner ? undefined : entry;
  const transactionId = owner.transactionId ?? defaultTransactionId;
  const { data: shownTransaction, isPending: isShownTransactionPending } = useQuery({
    ...transactionQueries.detail(transactionId ?? ''),
    enabled: isEntryBeside && transactionId !== undefined,
  });
  const back = {
    to: { search: writeSelectedEntry({ searchParams, entry: undefined }).toString() },
    label: BACK_LABEL,
    returnFocusId: transactionId === undefined ? '' : readTransactionLinkId(transactionId),
  };
  const writeClosed = isEntryBeside ? writeDroppedEntry : writeClosedEntry;
  const transactionDetails = (
    <>
      {isEntryOfOtherOwner && <Navigate to={back.to} replace state={locationState} />}
      <SelectedTransactionDetails
        baseCurrency={baseCurrency}
        defaultTransactionId={defaultTransactionId}
        isDefaultTransactionPending={isDefaultTransactionPending}
        readAccountLink={(account) =>
          omittedAccountIds?.includes(account.id) === true
            ? undefined
            : {
                search: writeSelectedEntry({
                  searchParams,
                  entry: { kind: 'account', id: account.id },
                }).toString(),
              }
        }
        readLocationLink={(locationId) =>
          omittedLocationIds?.includes(locationId) === true
            ? undefined
            : {
                to: {
                  search: writeSelectedEntry({
                    searchParams,
                    entry: { kind: 'location', id: locationId },
                  }).toString(),
                },
                id: readLocationLinkId(locationId),
              }
        }
      />
    </>
  );
  const entryDetails =
    shownEntry === undefined ? (
      isEntryBeside && (
        <SelectedAccountDetails
          form="panel"
          baseCurrency={baseCurrency}
          accountCount={accountCount}
          shownAccount={{
            kind: 'default',
            accountId:
              shownTransaction === undefined ? undefined : readFromAccountId(shownTransaction),
            isAccountPending:
              transactionId === undefined ? isDefaultTransactionPending : isShownTransactionPending,
          }}
          isKeptOpenOnDesktop
          isMoneyAccountOnly={false}
        />
      )
    ) : shownEntry.kind === 'location' ? (
      <SelectedLocationDetails locationId={shownEntry.id} back={back} writeClosed={writeClosed} />
    ) : (
      <SelectedAccountDetails
        form="panel"
        baseCurrency={baseCurrency}
        accountCount={accountCount}
        shownAccount={{
          kind: 'opened',
          accountId: shownEntry.id,
          back,
          writeAccount: ({ searchParams: shownSearchParams, accountId }) =>
            writeSelectedEntry({
              searchParams: shownSearchParams,
              entry: accountId === undefined ? undefined : { kind: 'account', id: accountId },
            }),
          writeClosed,
        }}
        isKeptOpenOnDesktop={false}
        isMoneyAccountOnly={false}
      />
    );
  if (isEntryBeside) {
    return (
      <>
        {transactionDetails}
        {entryDetails}
      </>
    );
  }

  return shownEntry === undefined ? transactionDetails : entryDetails;
}
