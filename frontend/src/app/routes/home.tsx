import { useQuery } from '@tanstack/react-query';

import { readBalanceRenderer } from '@/app/balance-renderer';
import {
  ENTRY_COLUMN_MENU_COLLAPSE_RANGE,
  TRANSACTION_MENU_COLLAPSE_RANGE,
} from '@/app/details-column';
import { HomeDetailsColumn } from '@/app/home-details-column';
import { useBaseCurrency } from '@/app/use-base-currency';
import { useCurrencyMinorUnits } from '@/app/use-currency-minor-units';
import { useShownAccountType } from '@/app/use-shown-account-type';
import { LoadError } from '@/components/load-error/load-error';
import { Page } from '@/components/page/page';
import { accountQueries } from '@/features/accounts/api/account-queries';
import { AccountTypeList } from '@/features/accounts/components/account-type-list';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { MonthSummary } from '@/features/summary/components/month-summary';
import { readTopTransactionId } from '@/features/transactions/components/feed-transactions';
import { RecentTransactions } from '@/features/transactions/components/recent-transactions';
import { useTransactionFeed } from '@/features/transactions/hooks/use-transaction-feed';
import { CURRENCIES_LOAD_ERROR } from '@/lib/format-money';

import styles from './home.module.css';

export const handle = {
  isLogoShownOnPhone: true,
  fullMenuCollapseRanges: [TRANSACTION_MENU_COLLAPSE_RANGE, ENTRY_COLUMN_MENU_COLLAPSE_RANGE],
};

export function Component() {
  const baseCurrency = useBaseCurrency();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const { data: summary } = useQuery(accountQueries.summary({}));
  const { data: dictionaries } = useQuery(dictionaryQueries.accounting());
  const feed = useTransactionFeed({
    isOpeningDayKept: false,
    isFirstPageErrorThrown: false,
    filterQuery: {},
  });
  const topTransactionId = readTopTransactionId(feed);
  const shownAccountType = useShownAccountType({
    defaultTransactionId: topTransactionId,
    isDefaultTransactionPending: feed.query.isPending,
    typeIds: summary?.types.map((type) => type.classification_id),
  });
  const isRecentShown = !(feed.query.isError && feed.query.data === undefined);
  return (
    <Page title="Home">
      {baseCurrency !== undefined && (
        <div className={styles['home']}>
          <div className={styles['summaries']}>
            {currencyMinorUnitsLoad.status === 'error' ? (
              <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
            ) : (
              <AccountTypeList
                baseCurrency={baseCurrency}
                selection={{
                  kind: 'home',
                  shownTypeId: shownAccountType.chosenTypeId ?? shownAccountType.defaultTypeId,
                  isTypeChosen: shownAccountType.chosenTypeId !== undefined,
                }}
                renderBalance={readBalanceRenderer({
                  baseCurrency,
                  currencyMinorUnitsLoad,
                  isDetailed: false,
                })}
              />
            )}
            <MonthSummary
              baseCurrency={baseCurrency}
              currencyMinorUnitsLoad={currencyMinorUnitsLoad}
            />
          </div>
          {isRecentShown && (
            <RecentTransactions
              feed={feed}
              topTransactionId={topTransactionId}
              baseCurrency={baseCurrency}
              currencyMinorUnitsLoad={currencyMinorUnitsLoad}
              transactionTypes={dictionaries?.transaction_types}
            />
          )}
          <div className={styles['details']}>
            <HomeDetailsColumn
              baseCurrency={baseCurrency}
              currencyMinorUnitsLoad={currencyMinorUnitsLoad}
              defaultTransactionId={topTransactionId}
              isDefaultTransactionPending={feed.query.isPending}
              shownAccountType={shownAccountType}
            />
          </div>
        </div>
      )}
    </Page>
  );
}
