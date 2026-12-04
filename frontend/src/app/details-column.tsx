import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { ACCOUNT_PAGE_SIZE, accountQueries } from '@/features/accounts/api/account-queries';
import {
  DESKTOP_MIN_WIDTH,
  ENTRY_COLUMN_MIN_WIDTH,
  useHasEntryColumn,
} from '@/hooks/use-is-desktop';
import { MONEY_ACCOUNT_KINDS } from '@/lib/account-kinds';

import styles from './details-column.module.css';
import { readSelectedEntry } from './selected-entry';
import { TransactionOrEntry } from './transaction-or-entry';
import type { FullMenuCollapseRange } from './use-menu-collapse';

export const TRANSACTION_MENU_COLLAPSE_RANGE = {
  from: DESKTOP_MIN_WIDTH,
  to: '71rem',
} satisfies FullMenuCollapseRange;
export const ENTRY_COLUMN_MENU_COLLAPSE_RANGE = {
  from: ENTRY_COLUMN_MIN_WIDTH,
  to: '97rem',
} satisfies FullMenuCollapseRange;

type DetailsColumnProps = Readonly<{
  baseCurrency: string;
  defaultTransactionId: string | undefined;
  isDefaultTransactionPending: boolean;
  omittedAccountIds: readonly string[] | undefined;
  omittedLocationIds: readonly string[] | undefined;
  leadingDetails:
    Readonly<{ details: ReactNode; isOpenedLast: boolean; isBeside: boolean }> | undefined;
  isEntryColumnAsked: boolean;
}>;

export function DetailsColumn({
  baseCurrency,
  defaultTransactionId,
  isDefaultTransactionPending,
  omittedAccountIds,
  omittedLocationIds,
  leadingDetails,
  isEntryColumnAsked,
}: DetailsColumnProps) {
  const [searchParams] = useSearchParams();
  const hasEntryColumn = useHasEntryColumn();
  const isEntryBeside = isEntryColumnAsked && hasEntryColumn;
  const { data: moneyAccountPage } = useQuery({
    ...accountQueries.list({
      size: ACCOUNT_PAGE_SIZE,
      kinds: [...MONEY_ACCOUNT_KINDS],
      order: 'recent_use',
    }),
    enabled: isEntryBeside || readSelectedEntry(searchParams)?.kind === 'account',
  });
  const transactionOrEntry = (
    <TransactionOrEntry
      baseCurrency={baseCurrency}
      defaultTransactionId={defaultTransactionId}
      isDefaultTransactionPending={isDefaultTransactionPending}
      omittedAccountIds={omittedAccountIds}
      omittedLocationIds={omittedLocationIds}
      accountCount={moneyAccountPage?.total}
      isEntryBeside={isEntryBeside}
    />
  );
  if (leadingDetails === undefined) {
    return (
      <div
        className={`${styles['detailsColumn'] ?? ''} ${isEntryBeside ? (styles['detailsBeside'] ?? '') : ''}`}
      >
        {transactionOrEntry}
      </div>
    );
  }

  const { details, isOpenedLast, isBeside } = leadingDetails;
  const leadingSelection = (
    <div className={isOpenedLast ? styles['selection'] : styles['earlierSelection']}>{details}</div>
  );
  const transactionSelection = (
    <div className={isOpenedLast ? styles['earlierSelection'] : styles['selection']}>
      {transactionOrEntry}
    </div>
  );
  if (isBeside) {
    return (
      <div className={`${styles['detailsColumn'] ?? ''} ${styles['detailsBeside'] ?? ''}`}>
        {transactionSelection}
        {leadingSelection}
      </div>
    );
  }

  return (
    <div className={styles['detailsColumn']}>
      {leadingSelection}
      {transactionSelection}
    </div>
  );
}
