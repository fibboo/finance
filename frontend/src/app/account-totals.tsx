import { useQuery } from '@tanstack/react-query';

import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import { accountQueries } from '@/features/accounts/api/account-queries';
import { readAccountCountText } from '@/features/accounts/components/account-count';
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

const LOAD_ERROR_MESSAGE = 'Account totals could not be loaded.';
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
  const isFailed =
    (totalQuery.isError && total === undefined) ||
    (filteredQuery !== undefined && filteredSummaryQuery.isError && filtered === undefined);
  if (currencyMinorUnitsLoad.status === 'error') {
    return (
      <section className={styles['totals']} aria-label="Account totals">
        <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
      </section>
    );
  }

  if (isFailed) {
    return (
      <section className={styles['totals']} aria-label="Account totals">
        <LoadError
          message={LOAD_ERROR_MESSAGE}
          onRetry={() => {
            void totalQuery.refetch();
            if (filteredQuery !== undefined) {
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
      aria-busy={total === undefined || (filteredQuery !== undefined && filtered === undefined)}
    >
      <div className={styles['total']}>
        <span className={styles['eyebrow']}>Total balance · {baseCurrency}</span>
        {total === undefined || baseMinorUnits === undefined ? (
          <Skeleton className={styles['totalSkeleton']} />
        ) : (
          <AccountBalanceSummary
            balance={total}
            baseCurrency={baseCurrency}
            baseMinorUnits={baseMinorUnits}
            isDetailed
          />
        )}
      </div>
      {filteredQuery !== undefined && (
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
