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

import { SelectedAccountDetails } from './selected-account-details';
import {
  readSelectedEntry,
  type SelectedEntry,
  writeClosedEntry,
  writeSelectedEntry,
} from './selected-entry';
import { SelectedLocationDetails } from './selected-location-details';
import { SelectedTransactionDetails } from './selected-transaction-details';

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

type TransactionOrEntryProps = Readonly<{
  baseCurrency: string;
  defaultTransactionId: string | undefined;
  isDefaultTransactionPending: boolean;
  omittedAccountIds: readonly string[] | undefined;
  omittedLocationIds: readonly string[] | undefined;
  accountCount: number | undefined;
}>;

export function TransactionOrEntry({
  baseCurrency,
  defaultTransactionId,
  isDefaultTransactionPending,
  omittedAccountIds,
  omittedLocationIds,
  accountCount,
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
  const back = {
    to: { search: writeSelectedEntry({ searchParams, entry: undefined }).toString() },
    label: BACK_LABEL,
    returnFocusId: transactionId === undefined ? '' : readTransactionLinkId(transactionId),
  };
  if (shownEntry === undefined) {
    return (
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
  }

  if (shownEntry.kind === 'location') {
    return <SelectedLocationDetails locationId={shownEntry.id} back={back} />;
  }

  return (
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
        writeClosed: writeClosedEntry,
      }}
      isKeptOpenOnDesktop={false}
      isMoneyAccountOnly={false}
    />
  );
}
