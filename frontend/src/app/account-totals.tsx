import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import { accountQueries } from '@/features/accounts/api/account-queries';
import { readAccountCountText } from '@/features/accounts/components/account-count';
import {
  AccountBalanceDetails,
  readHasBalanceDetails,
} from '@/features/summary/components/account-balance-details';
import { AccountBalanceSummary } from '@/features/summary/components/account-balance-summary';
import type { operations } from '@/lib/api-schema';
import {
  CURRENCIES_LOAD_ERROR,
  type CurrencyMinorUnitsLoad,
  readMinorUnits,
} from '@/lib/format-money';

import styles from './account-totals.module.css';

type AccountSummaryQuery = NonNullable<
  operations['get_account_summary_accounting_accounts_summary_get']['parameters']['query']
>;

const CHEVRON_ICON_PATH = 'm6 9 6 6 6-6';
const LOAD_ERROR_MESSAGE = 'Account totals could not be loaded.';
const TOTAL_LOAD_ERROR_MESSAGE = 'Total balance could not be loaded.';
const FILTERED_LOAD_ERROR_MESSAGE = 'Filtered total could not be loaded.';
const FILTERED_ESTIMATE_NOTE = 'The filtered total also includes the estimated balance.';

type AccountTotalsProps = Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  filteredQuery: Readonly<AccountSummaryQuery> | undefined;
  isDeletedShown: boolean;
}>;

export function AccountTotals({
  baseCurrency,
  currencyMinorUnitsLoad,
  filteredQuery,
  isDeletedShown,
}: AccountTotalsProps) {
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const detailsId = useId();
  const totalQuery = useQuery(accountQueries.summary({}));
  const filteredSummaryQuery = useQuery({
    ...accountQueries.summary(filteredQuery ?? {}),
    enabled: filteredQuery !== undefined,
  });
  const baseMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? readMinorUnits({
          currencyMinorUnits: currencyMinorUnitsLoad.currencyMinorUnits,
          currency: baseCurrency,
        })
      : undefined;
  const total = totalQuery.data?.total;
  const filtered = filteredQuery === undefined ? undefined : filteredSummaryQuery.data?.filtered;
  const isTotalFailed = totalQuery.isError && total === undefined;
  const isFilteredFailed =
    filteredQuery !== undefined && filteredSummaryQuery.isError && filtered === undefined;
  if (currencyMinorUnitsLoad.status === 'error') {
    return (
      <section className={styles['totals']} aria-label="Account totals">
        <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
      </section>
    );
  }

  if (isTotalFailed && (filteredQuery === undefined || isFilteredFailed)) {
    return (
      <section className={styles['totals']} aria-label="Account totals">
        <LoadError
          message={LOAD_ERROR_MESSAGE}
          onRetry={() => {
            void totalQuery.refetch();
            if (isFilteredFailed) {
              void filteredSummaryQuery.refetch();
            }
          }}
        />
      </section>
    );
  }

  return (
    <section
      className={styles['totals']}
      aria-label="Account totals"
      aria-busy={
        (total === undefined && !isTotalFailed) ||
        (filteredQuery !== undefined && filtered === undefined && !isFilteredFailed)
      }
    >
      {isTotalFailed && (
        <LoadError
          message={TOTAL_LOAD_ERROR_MESSAGE}
          onRetry={() => {
            void totalQuery.refetch();
          }}
        />
      )}
      {!isTotalFailed && (
        <div className={styles['total']}>
          <span className={styles['eyebrow']}>Total balance · {baseCurrency}</span>
          {total === undefined || baseMinorUnits === undefined ? (
            <Skeleton className={styles['totalSkeleton']} />
          ) : (
            <span className={styles['totalAmount']}>
              <AccountBalanceSummary
                balance={total}
                baseCurrency={baseCurrency}
                baseMinorUnits={baseMinorUnits}
                isDetailed={false}
              />
            </span>
          )}
          {total !== undefined && readHasBalanceDetails(total) && (
            <button
              type="button"
              className={styles['detailsToggle']}
              aria-label="Applied exchange rates"
              aria-expanded={isDetailsOpen}
              aria-controls={isDetailsOpen ? detailsId : undefined}
              onClick={() => {
                setIsDetailsOpen(!isDetailsOpen);
              }}
            >
              <svg className={styles['chevron']} aria-hidden="true" viewBox="0 0 24 24">
                <path d={CHEVRON_ICON_PATH} />
              </svg>
            </button>
          )}
        </div>
      )}
      {isDetailsOpen && total !== undefined && (
        <div id={detailsId} className={styles['details']}>
          <AccountBalanceDetails balance={total} baseCurrency={baseCurrency} />
        </div>
      )}
      {isFilteredFailed && (
        <LoadError
          message={FILTERED_LOAD_ERROR_MESSAGE}
          onRetry={() => {
            void filteredSummaryQuery.refetch();
          }}
        />
      )}
      {filteredQuery !== undefined && !isFilteredFailed && (
        <div className={styles['filtered']}>
          {filtered === undefined || baseMinorUnits === undefined ? (
            <>
              <Skeleton className={styles['countSkeleton']} />
              <Skeleton className={styles['filteredSkeleton']} />
            </>
          ) : (
            <>
              <span className={styles['eyebrow']}>
                {readAccountCountText(filtered.account_count)}{' '}
                {isDeletedShown ? 'deleted' : 'matched'}
              </span>
              <span className={styles['filteredAmount']}>
                <AccountBalanceSummary
                  balance={filtered}
                  baseCurrency={baseCurrency}
                  baseMinorUnits={baseMinorUnits}
                  isDetailed={false}
                />
              </span>
            </>
          )}
        </div>
      )}
      {(filtered?.estimated_total_balance ?? null) !== null && (
        <p className={styles['note']}>{FILTERED_ESTIMATE_NOTE}</p>
      )}
    </section>
  );
}
