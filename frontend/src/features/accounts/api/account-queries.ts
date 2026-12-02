import { queryOptions } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import type { components, operations } from '@/lib/api-schema';
import { NOT_FOUND_EXPECTED_META } from '@/lib/query-meta';
import { readAllPages } from '@/lib/read-all-pages';

type Account = components['schemas']['Account'];
type AccountPage = components['schemas']['Page_Account_'];
type AccountListQuery = NonNullable<
  operations['get_accounts_accounting_accounts_get']['parameters']['query']
>;
type AccountSummary = components['schemas']['AccountSummary'];
type AccountSummaryQuery = NonNullable<
  operations['get_account_summary_accounting_accounts_summary_get']['parameters']['query']
>;

export const ACCOUNT_PAGE_SIZE = 100;

async function fetchAccounts(query: Readonly<AccountListQuery>): Promise<AccountPage> {
  const accounts = readData(await apiClient.GET('/accounting/accounts', { params: { query } }));
  return accounts;
}

async function fetchAccount(accountId: string): Promise<Account> {
  const account = readData(
    await apiClient.GET('/accounting/accounts/{account_id}', {
      params: { path: { account_id: accountId } },
    }),
  );
  return account;
}

async function fetchAccountSummary(query: Readonly<AccountSummaryQuery>): Promise<AccountSummary> {
  const accountSummary = readData(
    await apiClient.GET('/accounting/accounts/summary', { params: { query } }),
  );
  return accountSummary;
}

const ACCOUNTS_KEY = ['accounts'] as const;
const SUMMARIES_KEY = [...ACCOUNTS_KEY, 'summary'] as const;

export const accountQueries = {
  all() {
    return { queryKey: ACCOUNTS_KEY };
  },
  list(query: Readonly<AccountListQuery>) {
    return queryOptions({
      queryKey: [...ACCOUNTS_KEY, 'list', query],
      queryFn: () => fetchAccounts(query),
    });
  },
  allPages(query: Readonly<Omit<AccountListQuery, 'page' | 'size'>>) {
    return queryOptions({
      queryKey: [...ACCOUNTS_KEY, 'all-pages', query],
      queryFn: () =>
        readAllPages((page) => fetchAccounts({ ...query, page, size: ACCOUNT_PAGE_SIZE })),
    });
  },
  summaries() {
    return { queryKey: SUMMARIES_KEY };
  },
  summary(query: Readonly<AccountSummaryQuery>) {
    return queryOptions({
      queryKey: [...SUMMARIES_KEY, query],
      queryFn: () => fetchAccountSummary(query),
    });
  },
  detail(accountId: string) {
    return queryOptions({
      queryKey: [...ACCOUNTS_KEY, 'detail', accountId],
      queryFn: () => fetchAccount(accountId),
      meta: NOT_FOUND_EXPECTED_META,
    });
  },
};
