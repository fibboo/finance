import { useQuery } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import { AccountTotals } from '@/app/account-totals';
import { readBalanceRenderer } from '@/app/balance-renderer';
import {
  CatalogClassificationFilters,
  readCatalogFilterSummary,
} from '@/app/catalog-classification-filters';
import {
  CATALOG_DESCRIPTION_SEPARATOR,
  CATALOG_MENU_COLLAPSE_RANGE,
  CatalogTransactions,
} from '@/app/catalog-transactions';
import { SelectedAccountDetails } from '@/app/selected-account-details';
import { ACCOUNTS_ICON_PATH } from '@/app/sections';
import { readTransactionsLink } from '@/app/transactions-link';
import { useBaseCurrency } from '@/app/use-base-currency';
import { useCurrencyMinorUnits } from '@/app/use-currency-minor-units';
import { CatalogFilters } from '@/components/catalog-list/catalog-filters';
import { readCatalogSearch, writeCatalogSearch } from '@/components/catalog-list/catalog-search';
import {
  readIsDeletedShown,
  readListedStatuses,
  storeIsDeletedShown,
  useStoredIsDeletedShown,
  writeIsDeletedShown,
} from '@/components/catalog-list/deleted-filter';
import { NoEntries } from '@/components/catalog-list/no-entries';
import { NoMatchingEntries } from '@/components/catalog-list/no-matching-entries';
import { NewButton } from '@/components/new-button/new-button';
import { Page } from '@/components/page/page';
import { SearchField } from '@/components/search-field/search-field';
import { Sheet } from '@/components/sheet/sheet';
import { ACCOUNT_PAGE_SIZE, accountQueries } from '@/features/accounts/api/account-queries';
import { ACCOUNT_SEARCH_FIELD_ID } from '@/features/accounts/api/account-search';
import {
  readClassificationFilter,
  writeClassificationFilter,
} from '@/features/accounts/api/category-type-filter';
import { classificationQueries } from '@/features/accounts/api/classification-queries';
import { readSelectedAccountId } from '@/features/accounts/api/selected-account';
import { readAccountGroups } from '@/features/accounts/components/account-group-list';
import { AccountGroups } from '@/features/accounts/components/account-groups';
import { AccountTypeList } from '@/features/accounts/components/account-type-list';
import { MoneyAccountForm } from '@/features/accounts/components/money-account-form';
import { useDisplayedTypeIds } from '@/features/accounts/hooks/use-displayed-type-ids';
import { currencyQueries } from '@/features/currencies/api/currency-queries';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { writeSelectedTransaction } from '@/features/transactions/api/selected-transaction';
import { FilterSummary } from '@/features/transactions/components/filter-summary';
import { useIsWideDesktop } from '@/hooks/use-is-desktop';
import { TYPED_SEARCH_STATE, useSearchField } from '@/hooks/use-search-field';
import { MONEY_ACCOUNT_KINDS } from '@/lib/account-kinds';
import { readClassificationLabel } from '@/lib/classification-label';
import { isThrownWithoutData } from '@/lib/query-meta';
import { readSearchTerm } from '@/lib/search-term';

import styles from './accounts.module.css';

export const handle = { fullMenuCollapseRanges: [CATALOG_MENU_COLLAPSE_RANGE] };

function readAccountCount(
  total: number | undefined,
): Readonly<{ value: number; label: string }> | undefined {
  const accountCount =
    total === undefined ? undefined : { value: total, label: total === 1 ? 'account' : 'accounts' };
  return accountCount;
}

export function Component() {
  const baseCurrency = useBaseCurrency();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const isWideDesktop = useIsWideDesktop();
  const [isCreating, setIsCreating] = useState(false);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const listSearchParams = writeSelectedTransaction({ searchParams, transactionId: undefined });
  const search = readCatalogSearch(searchParams);
  const searchField = useSearchField(search);
  const searchTerm = readSearchTerm(search);
  const { data: classifications } = useQuery(classificationQueries.list('MONEY_ACCOUNT'));
  const classificationIds = readClassificationFilter({
    searchParams,
    param: 'account_type',
    classifications,
  });
  const hasTypeFilter =
    classificationIds.length > 0 && classificationIds.length < (classifications?.length ?? 0);
  const chosenTypeId =
    hasTypeFilter && classificationIds.length === 1 ? classificationIds[0] : undefined;
  const stripTypeId = classificationIds.length === 1 ? classificationIds[0] : undefined;
  const isStoredDeletedShown = useStoredIsDeletedShown('accounts');
  const isDeletedShown = readIsDeletedShown({ searchParams, isStoredDeletedShown });
  const filterSummary = readCatalogFilterSummary({
    classifications,
    chosenIds: classificationIds,
    isDeletedShown,
  });
  const isSearched = searchTerm !== undefined || hasTypeFilter;
  const isFiltered = isSearched || isDeletedShown;
  const isTotalFiltered =
    searchTerm !== undefined || isDeletedShown || (hasTypeFilter && chosenTypeId === undefined);
  const accountFilters = {
    statuses: readListedStatuses(isDeletedShown),
    ...(searchTerm !== undefined && { search_term: searchTerm }),
    ...(hasTypeFilter && { classification_ids: [...classificationIds] }),
  };
  const accountQuery = {
    size: ACCOUNT_PAGE_SIZE,
    kinds: [...MONEY_ACCOUNT_KINDS],
    order: 'recent_use' as const,
  };
  const { data: allAccountPage } = useQuery({
    ...accountQueries.list({ ...accountQuery, statuses: ['ACTIVE'] }),
    throwOnError: isThrownWithoutData,
  });
  const { data: accountPage } = useQuery({
    ...accountQueries.list({ ...accountQuery, ...accountFilters }),
    enabled: isFiltered,
    throwOnError: isThrownWithoutData,
  });
  const accountSummaryQuery = useQuery(accountQueries.summary({}));
  const accountSummary = accountSummaryQuery.data;
  const displayedTypeIds = useDisplayedTypeIds(
    accountSummary?.types.map((typeBalance) => typeBalance.classification_id) ?? [],
  );
  const { data: activeAccounts } = useQuery({
    ...accountQueries.allPages({
      kinds: [...MONEY_ACCOUNT_KINDS],
      statuses: ['ACTIVE'],
      order: 'recent_use',
    }),
    enabled: !isFiltered,
    throwOnError: isThrownWithoutData,
  });
  const selectedAccountId = readSelectedAccountId(searchParams);
  const isTypeOrderPending = accountSummary === undefined && !accountSummaryQuery.isError;
  const accountGroups =
    activeAccounts === undefined || classifications === undefined || isTypeOrderPending
      ? undefined
      : readAccountGroups({
          accounts: activeAccounts,
          typeIds: displayedTypeIds,
          typeBalances: accountSummary?.types ?? [],
          classifications,
        });
  const isNothingMatched = isSearched && accountPage?.items.length === 0;
  const hasNoDeletedAccounts = isDeletedShown && !isSearched && accountPage?.items.length === 0;
  const listedAccounts = isFiltered
    ? isNothingMatched
      ? []
      : (accountPage?.items ?? [])
    : (accountGroups ?? []).flatMap((group) => group.accounts);
  const isListPending = isFiltered ? accountPage === undefined : accountGroups === undefined;
  const topAccountId = listedAccounts[0]?.id;
  const chosenAccount = listedAccounts.find((account) => account.id === selectedAccountId);
  const shownAccount =
    chosenAccount ?? listedAccounts.find((account) => account.id === topAccountId);
  const { data: dictionaries } = useQuery(dictionaryQueries.accounting());
  const { data: currencies } = useQuery(currencyQueries.recentUse());

  function selectClassifications(nextClassificationIds: readonly string[]) {
    setSearchParams(
      writeClassificationFilter({
        searchParams: listSearchParams,
        param: 'account_type',
        classificationIds: nextClassificationIds,
      }),
      { replace: true },
    );
  }

  function changeDeleted(isShown: boolean, params = listSearchParams) {
    setSearchParams(
      writeIsDeletedShown({
        searchParams: params,
        isStoredDeletedShown,
        isDeletedShown: isShown,
      }),
      { replace: true },
    );
    storeIsDeletedShown({ page: 'accounts', isDeletedShown: isShown });
  }

  function clearFilters(params: URLSearchParams) {
    const filtersCleared = writeClassificationFilter({
      searchParams: params,
      param: 'account_type',
      classificationIds: [],
    });
    if (isDeletedShown) {
      changeDeleted(false, filtersCleared);
    } else {
      setSearchParams(filtersCleared, { replace: true });
    }
  }

  function closeForm() {
    setIsCreating(false);
  }

  return (
    <Page
      title="Accounts"
      count={readAccountCount(allAccountPage?.total)}
      actions={
        <>
          <SearchField
            key={searchField.fieldKey}
            id={ACCOUNT_SEARCH_FIELD_ID}
            label="Search accounts"
            term={search}
            isFocusedOnMount={searchField.isFocusedOnMount}
            onSearch={(nextSearch) => {
              setSearchParams(
                writeCatalogSearch({ searchParams: listSearchParams, search: nextSearch }),
                {
                  replace: true,
                  state: TYPED_SEARCH_STATE,
                },
              );
            }}
          />
          <CatalogClassificationFilters
            kind="MONEY_ACCOUNT"
            chosenIds={classificationIds}
            isOpen={isFiltersOpen}
            triggerRef={filterTriggerRef}
            onOpenChange={setIsFiltersOpen}
            total={isFiltered ? accountPage?.total : allAccountPage?.total}
            onChoose={selectClassifications}
            onClear={() => {
              clearFilters(listSearchParams);
            }}
            isDeletedShown={isDeletedShown}
            onDeletedShownChange={changeDeleted}
          />
          <NewButton
            entityName="account"
            isDisabled={currencies === undefined || baseCurrency === undefined}
            onClick={() => {
              setIsCreating(true);
            }}
          />
        </>
      }
    >
      {baseCurrency !== undefined && (
        <div className={isWideDesktop ? styles['accountsWithTransactions'] : styles['accounts']}>
          <div className={isWideDesktop ? styles['list'] : styles['plainList']}>
            <AccountTotals
              baseCurrency={baseCurrency}
              currencyMinorUnitsLoad={currencyMinorUnitsLoad}
              filteredQuery={isTotalFiltered ? accountFilters : undefined}
              isDeletedShown={isDeletedShown}
            />
            <AccountTypeList
              baseCurrency={baseCurrency}
              selection={{
                kind: 'filter',
                chosenTypeId: stripTypeId,
                isAllChosen: !hasTypeFilter && stripTypeId === undefined,
                listSearchParams,
              }}
              renderBalance={readBalanceRenderer({
                baseCurrency,
                currencyMinorUnitsLoad,
                isDetailed: false,
              })}
            />
            <div className={isFiltered ? styles['flatPanel'] : styles['groupPanel']}>
              {filterSummary.length > 0 && (
                <CatalogFilters
                  segment={undefined}
                  summary={
                    <FilterSummary
                      summary={filterSummary}
                      onOpen={() => {
                        setIsFiltersOpen(true);
                      }}
                      onReset={() => {
                        filterTriggerRef.current?.focus();
                        clearFilters(listSearchParams);
                      }}
                    />
                  }
                />
              )}
              <div className={styles['accountRows']}>
                {isNothingMatched ? (
                  <NoMatchingEntries
                    entityNames="accounts"
                    isFiltered={hasTypeFilter || isDeletedShown}
                    onClear={() => {
                      searchField.focusAfterClear();
                      clearFilters(
                        writeCatalogSearch({ searchParams: listSearchParams, search: '' }),
                      );
                    }}
                  />
                ) : hasNoDeletedAccounts ? (
                  <NoEntries
                    iconPath={ACCOUNTS_ICON_PATH}
                    title="No deleted accounts"
                    text="Accounts you delete show up here."
                  />
                ) : (
                  <AccountGroups
                    layout={
                      isFiltered
                        ? {
                            kind: 'flat',
                            accounts: accountPage?.items,
                            isTypeShown: chosenTypeId === undefined,
                          }
                        : {
                            kind: 'grouped',
                            groups: accountGroups,
                            renderBalance: readBalanceRenderer({
                              baseCurrency,
                              currencyMinorUnitsLoad,
                              isDetailed: false,
                            }),
                          }
                    }
                    classifications={classifications}
                    topAccountId={topAccountId}
                    baseCurrency={baseCurrency}
                    currencyMinorUnitsLoad={currencyMinorUnitsLoad}
                    listSearchParams={listSearchParams}
                    isParamIgnored={isWideDesktop && chosenAccount === undefined}
                  />
                )}
              </div>
            </div>
          </div>
          {isWideDesktop ? (
            (shownAccount !== undefined || isListPending) && (
              <CatalogTransactions
                entryFeed={
                  shownAccount === undefined
                    ? undefined
                    : {
                        name: shownAccount.name,
                        isDeleted: shownAccount.status === 'DELETED',
                        description: [
                          readClassificationLabel({
                            classifications,
                            classificationId: shownAccount.classification_id,
                          }),
                          shownAccount.currency ?? baseCurrency,
                          'recent transactions',
                        ]
                          .filter((part) => part !== undefined)
                          .join(CATALOG_DESCRIPTION_SEPARATOR),
                        filterQuery: { account_ids: [shownAccount.id] },
                        transactionsLink: readTransactionsLink(shownAccount),
                      }
                }
                emptyText="No transactions in this account yet"
                transactionTypes={dictionaries?.transaction_types}
                summary={
                  <SelectedAccountDetails
                    form="summary"
                    baseCurrency={baseCurrency}
                    accountCount={allAccountPage?.total}
                    shownAccount={{
                      kind: 'selected',
                      defaultAccountId: shownAccount?.id,
                      isDefaultAccountPending: isListPending,
                      isParamIgnored: chosenAccount === undefined,
                    }}
                    isKeptOpenOnDesktop
                    isMoneyAccountOnly
                  />
                }
              />
            )
          ) : (
            <SelectedAccountDetails
              form="panel"
              baseCurrency={baseCurrency}
              accountCount={allAccountPage?.total}
              shownAccount={{
                kind: 'selected',
                defaultAccountId: topAccountId,
                isDefaultAccountPending: isListPending,
                isParamIgnored: false,
              }}
              isKeptOpenOnDesktop
              isMoneyAccountOnly
            />
          )}
        </div>
      )}
      {isCreating && currencies !== undefined && baseCurrency !== undefined && (
        <Sheet label="New account" onClose={closeForm}>
          <MoneyAccountForm
            mode={{ kind: 'create', name: '', onCreated: closeForm }}
            currencies={currencies}
            baseCurrency={baseCurrency}
            onBack={closeForm}
          />
        </Sheet>
      )}
    </Page>
  );
}
