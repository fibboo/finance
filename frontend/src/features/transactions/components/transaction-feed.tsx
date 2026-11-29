import { type ReactNode, useRef } from 'react';

import { LoadError } from '@/components/load-error/load-error';
import type { components } from '@/lib/api-schema';
import { CURRENCIES_LOAD_ERROR, type CurrencyMinorUnitsLoad } from '@/lib/format-money';

import { useAnchorScroll } from '../hooks/use-anchor-scroll';
import type { TransactionFeedQuery } from '../hooks/use-transaction-feed';
import { BackToTop } from './back-to-top';
import { readFeedTransactions } from './feed-transactions';
import { NoTransactions } from './no-transactions';
import styles from './transaction-feed.module.css';
import { type RowSelection, TransactionDayList } from './transaction-day-list';
import { TransactionSkeletonRows } from './transaction-skeleton-rows';

type DictionaryItem = components['schemas']['DictionaryItem'];

const LOADING_MORE_ROW_COUNT = 2;
const NEXT_PAGE_MARGIN = '0% 0% 50% 0%';
const NEWER_PAGE_MARGIN = '50% 0% 0% 0%';

function observeEdge({
  edge,
  rootMargin,
  onReached,
}: Readonly<{ edge: HTMLDivElement | null; rootMargin: string; onReached: () => void }>) {
  if (edge === null) {
    return undefined;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        onReached();
      }
    },
    { root: edge.parentElement, rootMargin },
  );
  observer.observe(edge);
  return () => {
    observer.disconnect();
  };
}

type TransactionFeedProps = Readonly<{
  feed: TransactionFeedQuery;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  transactionTypes: readonly DictionaryItem[] | undefined;
  topTransactionId: string | undefined;
  label: string;
  header?: ReactNode;
  isGroupedByDay?: boolean;
  selection?: RowSelection;
  omittedAccountIds?: readonly string[];
  omittedLocationIds?: readonly string[];
  emptyState?: ReactNode;
  onReturnToToday?: () => void;
}>;

export function TransactionFeed({
  feed,
  baseCurrency,
  currencyMinorUnitsLoad,
  transactionTypes,
  topTransactionId,
  label,
  header,
  isGroupedByDay = true,
  selection = 'keysOnPage',
  omittedAccountIds = [],
  omittedLocationIds = [],
  emptyState = <NoTransactions />,
  onReturnToToday,
}: TransactionFeedProps) {
  const { query, newerQuery, anchorDate, pageSize, isScrolledDown, setIsScrolledDown } = feed;
  const rowsRef = useRef<HTMLDivElement>(null);
  const {
    data,
    isPending,
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = query;
  const { newerTransactions, olderTransactions, transactions } = readFeedTransactions(feed);
  useAnchorScroll({
    rowsRef,
    isAnchorReady: anchorDate !== undefined && data !== undefined,
    anchorDayDate: olderTransactions[0]?.transaction_date,
    newerTransactionCount: newerTransactions.length,
    transactionCount: transactions.length,
  });
  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const isNewerFailed = newerQuery?.isError === true;
  const canLoadNewer =
    newerQuery !== undefined &&
    newerQuery.hasNextPage &&
    !newerQuery.isFetching &&
    !newerQuery.isError;
  return (
    <section
      aria-label={label}
      aria-busy={
        isPending ||
        isFetchingNextPage ||
        transactionTypes === undefined ||
        currencyMinorUnitsLoad.status === 'pending'
      }
      className={styles['transactions']}
    >
      {header}
      <div
        ref={rowsRef}
        className={styles['rows']}
        onScroll={(event) => {
          setIsScrolledDown(event.currentTarget.scrollTop > 0);
        }}
      >
        {currencyMinorUnitsLoad.status === 'error' ? (
          <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
        ) : data === undefined ||
          transactionTypes === undefined ||
          currencyMinorUnits === undefined ? (
          <TransactionSkeletonRows count={pageSize} />
        ) : transactions.length > 0 ? (
          <>
            {isNewerFailed && (
              <LoadError
                message="Couldn't load newer"
                onRetry={() => {
                  void (newerQuery.data === undefined
                    ? newerQuery.refetch()
                    : newerQuery.fetchNextPage());
                }}
              />
            )}
            {canLoadNewer && (
              <div
                ref={(edge) =>
                  observeEdge({
                    edge,
                    rootMargin: NEWER_PAGE_MARGIN,
                    onReached: () => {
                      void newerQuery.fetchNextPage();
                    },
                  })
                }
              />
            )}
            <TransactionDayList
              transactions={transactions}
              baseCurrency={baseCurrency}
              currencyMinorUnits={currencyMinorUnits}
              transactionTypes={transactionTypes}
              topTransactionId={topTransactionId}
              isGroupedByDay={isGroupedByDay}
              selection={selection}
              omittedAccountIds={omittedAccountIds}
              omittedLocationIds={omittedLocationIds}
            />
            {isFetchingNextPage && <TransactionSkeletonRows count={LOADING_MORE_ROW_COUNT} />}
            {hasNextPage && !isFetchingNextPage && isFetchNextPageError && (
              <LoadError
                message="Couldn't load more"
                onRetry={() => {
                  void fetchNextPage();
                }}
              />
            )}
            {hasNextPage && !isFetchNextPageError && (
              <div
                ref={(edge) =>
                  observeEdge({
                    edge,
                    rootMargin: NEXT_PAGE_MARGIN,
                    onReached: () => {
                      if (!isFetching) {
                        void fetchNextPage();
                      }
                    },
                  })
                }
              />
            )}
          </>
        ) : (
          emptyState
        )}
      </div>
      {isScrolledDown && (
        <BackToTop
          onClick={() => {
            if (anchorDate !== undefined && onReturnToToday !== undefined) {
              onReturnToToday();
            } else {
              rowsRef.current?.scrollTo({ top: 0 });
            }
          }}
        />
      )}
    </section>
  );
}
