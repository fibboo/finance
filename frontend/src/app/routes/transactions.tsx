import { queryOptions, useQueries, useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import {
  DetailsColumn,
  ENTRY_COLUMN_MENU_COLLAPSE_RANGE,
  TRANSACTION_MENU_COLLAPSE_RANGE,
} from '@/app/details-column';
import { writeSelectedEntry } from '@/app/selected-entry';
import { useAccountOptionChoices } from '@/app/use-account-option-choices';
import { useBaseCurrency } from '@/app/use-base-currency';
import { useCurrencyMinorUnits } from '@/app/use-currency-minor-units';
import { useOpenNewTransaction } from '@/app/use-open-new-transaction';
import { NewButton } from '@/components/new-button/new-button';
import { Page } from '@/components/page/page';
import { SearchField } from '@/components/search-field/search-field';
import { ACCOUNT_PAGE_SIZE, accountQueries } from '@/features/accounts/api/account-queries';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { LOCATION_PAGE_SIZE, locationQueries } from '@/features/locations/api/location-queries';
import { ImportIcon } from '@/features/transaction-imports/components/import-icon';
import { writeSelectedTransaction } from '@/features/transactions/api/selected-transaction';
import {
  readAppliedFilterCount,
  hasAccountIdParams,
  readAccountIdParams,
  hasNarrowingFilters,
  isSortedByDate,
  readTransactionFilterQuery,
  readTransactionFilters,
  readTransactionListKey,
  readTransactionSearch,
  type TransactionFilters,
  writeTransactionFilters,
  writeTransactionSearch,
} from '@/features/transactions/api/transaction-filters';
import { FilterPanel } from '@/features/transactions/components/filter-panel';
import {
  FiltersPanel,
  type FiltersPanelHandle,
} from '@/features/transactions/components/filters-panel';
import { FilterSummary } from '@/features/transactions/components/filter-summary';
import { readFilterSummary } from '@/features/transactions/components/filter-labels';
import { readTopTransactionId } from '@/features/transactions/components/feed-transactions';
import { NoMatchingTransactions } from '@/features/transactions/components/no-matching-transactions';
import { TransactionFeed } from '@/features/transactions/components/transaction-feed';
import { useDateJump } from '@/features/transactions/hooks/use-date-jump';
import { useTransactionFeed } from '@/features/transactions/hooks/use-transaction-feed';
import { TYPED_SEARCH_STATE, useSearchField } from '@/hooks/use-search-field';
import { useToday } from '@/hooks/use-today';
import { isMoneyAccountKind, MONEY_ACCOUNT_KINDS } from '@/lib/account-kinds';
import { ApiError, NOT_FOUND_STATUS } from '@/lib/api-error';
import type { components } from '@/lib/api-schema';
import { readMinorUnits } from '@/lib/format-money';
import { isThrownWithoutData } from '@/lib/query-meta';

import styles from './transactions.module.css';

type Account = components['schemas']['Account'];
type AccountKind = components['schemas']['AccountKind'];

export const handle = {
  fullMenuCollapseRanges: [TRANSACTION_MENU_COLLAPSE_RANGE, ENTRY_COLUMN_MENU_COLLAPSE_RANGE],
};

function readTransactionCount(
  total: number | undefined,
): Readonly<{ value: number; label: string }> | undefined {
  const transactionCount =
    total === undefined
      ? undefined
      : { value: total, label: total === 1 ? 'transaction' : 'transactions' };
  return transactionCount;
}

function readAccountsQuery(kinds: readonly AccountKind[]) {
  const accountsQuery = queryOptions({
    ...accountQueries.list({ size: ACCOUNT_PAGE_SIZE, kinds: [...kinds], order: 'recent_use' }),
    throwOnError: isThrownWithoutData,
  });
  return accountsQuery;
}

function readUnlistedAccountIds({
  accountIds,
  listedAccounts,
}: Readonly<{
  accountIds: readonly string[];
  listedAccounts: readonly Readonly<Account>[] | undefined;
}>): string[] {
  const unlistedAccountIds =
    listedAccounts === undefined
      ? []
      : [...new Set(accountIds)].filter(
          (accountId) => !listedAccounts.some((account) => account.id === accountId),
        );
  return unlistedAccountIds;
}

function isThrownUnlessNotFound(error: unknown): boolean {
  const isThrown = !(error instanceof ApiError && error.status === NOT_FOUND_STATUS);
  return isThrown;
}

function readJumpDate({
  date,
  filters,
}: Readonly<{ date: string; filters: TransactionFilters }>): string {
  const jumpDate =
    filters.date_from !== undefined && date < filters.date_from ? filters.date_from : date;
  return jumpDate;
}

export function Component() {
  const filtersPanelRef = useRef<FiltersPanelHandle>(null);
  const [filterResetVersion, setFilterResetVersion] = useState(0);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [keptAccountIds, setKeptAccountIds] = useState<readonly string[]>([]);
  const baseCurrency = useBaseCurrency();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const baseMinorUnits =
    baseCurrency === undefined || currencyMinorUnits === undefined
      ? undefined
      : readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const today = useToday();
  const [searchParams, setSearchParams] = useSearchParams();
  const listSearchParams = writeSelectedEntry({
    searchParams: writeSelectedTransaction({ searchParams, transactionId: undefined }),
    entry: undefined,
  });
  const listKey = readTransactionListKey(listSearchParams);
  const search = readTransactionSearch(searchParams);
  const searchField = useSearchField(search);
  const openNewTransaction = useOpenNewTransaction();
  const { anchorDate, jumpToDate, clearJump } = useDateJump(listKey);
  const { data: dictionaries } = useQuery({
    ...dictionaryQueries.accounting(),
    throwOnError: true,
  });
  const optionChoices = useAccountOptionChoices({
    dictionaries,
    isEnabled: isFiltersOpen,
    hasCategories: true,
    isFailureThrown: true,
  });
  const { data: moneyAccounts } = useQuery(readAccountsQuery(MONEY_ACCOUNT_KINDS));
  const { data: categories } = useQuery(readAccountsQuery(['EXPENSE']));
  const { data: incomeSources } = useQuery(readAccountsQuery(['INCOME']));
  const { data: locations } = useQuery({
    ...locationQueries.list({ size: LOCATION_PAGE_SIZE, order: 'recent_use' }),
    throwOnError: isThrownWithoutData,
  });
  const chosenAccountIds = readAccountIdParams(searchParams);
  const unlistedAccountQueries = useQueries({
    queries: readUnlistedAccountIds({
      accountIds: [...chosenAccountIds, ...keptAccountIds],
      listedAccounts:
        moneyAccounts === undefined || categories === undefined || incomeSources === undefined
          ? undefined
          : [...moneyAccounts.items, ...categories.items, ...incomeSources.items],
    }).map((accountId) => ({
      ...accountQueries.detail(accountId),
      throwOnError: isThrownUnlessNotFound,
    })),
  });
  const unlistedAccounts = unlistedAccountQueries.flatMap((query) =>
    query.data === undefined ? [] : [query.data],
  );
  const accounts =
    moneyAccounts === undefined ||
    categories === undefined ||
    incomeSources === undefined ||
    unlistedAccountQueries.some((query) => query.isPending)
      ? undefined
      : {
          account_ids: [
            ...moneyAccounts.items,
            ...unlistedAccounts.filter((account) => isMoneyAccountKind(account.kind)),
          ],
          category_ids: [
            ...categories.items,
            ...unlistedAccounts.filter((account) => account.kind === 'EXPENSE'),
          ],
          income_source_ids: [
            ...incomeSources.items,
            ...unlistedAccounts.filter((account) => account.kind === 'INCOME'),
          ],
        };
  const filters =
    dictionaries === undefined ||
    baseMinorUnits === undefined ||
    (accounts === undefined && hasAccountIdParams(searchParams))
      ? undefined
      : readTransactionFilters({
          searchParams,
          orders: dictionaries.transaction_orders,
          accounts,
          baseMinorUnits,
          today,
        });
  const feed = useTransactionFeed({
    isOpeningDayKept: true,
    isFirstPageErrorThrown: true,
    filterQuery: filters === undefined ? undefined : readTransactionFilterQuery(filters),
    anchorDate,
  });
  const topTransactionId = readTopTransactionId(feed);
  const filterItems =
    accounts === undefined || locations === undefined
      ? undefined
      : { ...accounts, location_ids: locations.items };
  const filterSummary =
    baseCurrency !== undefined &&
    baseMinorUnits !== undefined &&
    dictionaries !== undefined &&
    filters !== undefined &&
    filterItems !== undefined
      ? readFilterSummary({
          filters,
          baseCurrency,
          baseMinorUnits,
          transactionTypes: dictionaries.transaction_types,
          transactionOrders: dictionaries.transaction_orders,
          items: filterItems,
        })
      : [];

  function changeFiltersOpen(isOpen: boolean) {
    setIsFiltersOpen(isOpen);
    setKeptAccountIds(isOpen ? chosenAccountIds : []);
  }

  function resetFilters() {
    setFilterResetVersion((version) => version + 1);
    clearJump();
    setSearchParams(writeTransactionSearch({ searchParams: new URLSearchParams(), search }));
  }

  function applyFilters(change: Partial<TransactionFilters>, jumpDate?: string) {
    if (filters === undefined) {
      return;
    }
    const nextFilters = { ...filters, ...change };
    const nextSearchParams = writeTransactionFilters(nextFilters);
    setSearchParams(nextSearchParams);
    if (jumpDate === undefined) {
      clearJump();
    } else {
      jumpToDate({
        date: readJumpDate({ date: jumpDate, filters: nextFilters }),
        listKey: readTransactionListKey(nextSearchParams),
      });
    }
  }

  return (
    <Page
      title="Transactions"
      count={readTransactionCount(feed.total)}
      actions={
        <>
          <SearchField
            key={searchField.fieldKey}
            id="transaction-search"
            label="Search transactions"
            term={search}
            isFocusedOnMount={searchField.isFocusedOnMount}
            onSearch={(nextSearch) => {
              setSearchParams(
                writeTransactionSearch({ searchParams: listSearchParams, search: nextSearch }),
                { replace: true, state: TYPED_SEARCH_STATE },
              );
            }}
          />
          <FilterPanel
            count={filters === undefined ? 0 : readAppliedFilterCount(filters)}
            isOpen={isFiltersOpen}
            isDisabled={
              baseCurrency === undefined ||
              dictionaries === undefined ||
              filters === undefined ||
              filterItems === undefined
            }
            onOpenChange={changeFiltersOpen}
            onBeforeClose={() => {
              filtersPanelRef.current?.applyPendingChanges();
            }}
          >
            {(close) =>
              baseCurrency !== undefined &&
              baseMinorUnits !== undefined &&
              dictionaries !== undefined &&
              filters !== undefined &&
              filterItems !== undefined && (
                <FiltersPanel
                  ref={filtersPanelRef}
                  key={filterResetVersion}
                  filters={filters}
                  today={today}
                  anchorDate={anchorDate}
                  baseCurrency={baseCurrency}
                  baseMinorUnits={baseMinorUnits}
                  dictionaries={dictionaries}
                  optionChoices={optionChoices}
                  items={filterItems}
                  total={feed.total}
                  isTotalPending={feed.total === undefined}
                  onApply={applyFilters}
                  onJump={(monthEnd) => {
                    jumpToDate({ date: readJumpDate({ date: monthEnd, filters }), listKey });
                  }}
                  onReset={resetFilters}
                  onClose={close}
                />
              )
            }
          </FilterPanel>
          <Link to="/import" className={styles['importAction']} aria-label="Import">
            <ImportIcon icon="import" />
            <span className={styles['importLabel']}>Import</span>
          </Link>
          <NewButton entityName="transaction" isDisabled={false} onClick={openNewTransaction} />
        </>
      }
    >
      <div className={styles['transactions']}>
        <div className={styles['feed']}>
          {filterSummary.length > 0 && (
            <FilterSummary
              summary={filterSummary}
              onOpen={() => {
                changeFiltersOpen(true);
              }}
              onReset={resetFilters}
            />
          )}
          {baseCurrency !== undefined && (
            <TransactionFeed
              key={`${listKey}#${feed.anchorDate ?? ''}`}
              feed={feed}
              baseCurrency={baseCurrency}
              currencyMinorUnitsLoad={currencyMinorUnitsLoad}
              transactionTypes={dictionaries?.transaction_types}
              topTransactionId={topTransactionId}
              label="Transactions"
              isGroupedByDay={filters === undefined || isSortedByDate(filters)}
              onReturnToToday={clearJump}
              {...(filters !== undefined &&
                hasNarrowingFilters(filters) && {
                  emptyState: (
                    <NoMatchingTransactions
                      onReset={() => {
                        clearJump();
                        searchField.focusAfterClear();
                        setSearchParams({});
                      }}
                    />
                  ),
                })}
            />
          )}
        </div>
        {baseCurrency !== undefined && (
          <div className={styles['details']}>
            <DetailsColumn
              baseCurrency={baseCurrency}
              defaultTransactionId={topTransactionId}
              isDefaultTransactionPending={feed.query.isPending}
              omittedAccountIds={undefined}
              omittedLocationIds={undefined}
              leadingDetails={undefined}
              isEntryColumnAsked
            />
          </div>
        )}
      </div>
    </Page>
  );
}
