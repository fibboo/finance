import { queryOptions } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import { ApiError, NOT_FOUND_STATUS } from '@/lib/api-error';
import type { operations } from '@/lib/api-schema';
import { readAllPages } from '@/lib/read-all-pages';

import type { ImportGroup, ImportRow } from './import-decisions';

type RowsParams = Readonly<{ importId: string; page: number; hasErrors: boolean }>;
type RowsQuery = NonNullable<
  operations['get_transaction_import_rows_accounting_transaction_imports__import_id__rows_get']['parameters']['query']
>;

const ROW_PAGE_SIZE = 100;

async function fetchRows({
  importId,
  query,
  signal,
}: Readonly<{ importId: string; query: RowsQuery; signal: AbortSignal }>) {
  const page = readData(
    await apiClient.GET('/accounting/transaction-imports/{import_id}/rows', {
      params: { path: { import_id: importId }, query },
      signal,
    }),
  );
  return page;
}

async function fetchAllRows({
  importId,
  filters,
  signal,
}: Readonly<{ importId: string; filters: RowsQuery; signal: AbortSignal }>): Promise<ImportRow[]> {
  const rows = await readAllPages((page) =>
    fetchRows({ importId, query: { ...filters, page, size: ROW_PAGE_SIZE }, signal }),
  );
  return rows;
}

export const transactionImportQueries = {
  current() {
    return queryOptions({
      queryKey: ['transaction-imports', 'current'],
      async queryFn({ signal }) {
        try {
          return readData(
            await apiClient.GET('/accounting/transaction-imports/current', { signal }),
          );
        } catch (error) {
          if (error instanceof ApiError && error.status === NOT_FOUND_STATUS) {
            return null;
          }
          throw error;
        }
      },
    });
  },
  rowLists(importId: string) {
    return { queryKey: ['transaction-imports', importId, 'rows'] as const };
  },
  rows({ importId, page, hasErrors }: RowsParams) {
    return queryOptions({
      queryKey: [...transactionImportQueries.rowLists(importId).queryKey, { page, hasErrors }],
      queryFn: ({ signal }) =>
        fetchRows({
          importId,
          query: { page, ...(hasErrors && { has_errors: true }) },
          signal,
        }),
    });
  },
  duplicates(importId: string) {
    return queryOptions({
      queryKey: [...transactionImportQueries.rowLists(importId).queryKey, 'duplicates'],
      queryFn: ({ signal }) => fetchAllRows({ importId, filters: { is_duplicate: true }, signal }),
    });
  },
  allRows(importId: string) {
    return queryOptions({
      queryKey: ['transaction-imports', importId, 'file-rows'],
      queryFn: ({ signal }) => fetchAllRows({ importId, filters: {}, signal }),
    });
  },
  groupRows({
    importId,
    group,
  }: Readonly<{ importId: string; group: Pick<ImportGroup, 'kind' | 'name' | 'currency'> }>) {
    const filters = {
      entity_kind: group.kind,
      ...(group.name !== null && { entity_name: group.name }),
      ...(group.currency !== null && { entity_currency: group.currency }),
    };
    return queryOptions({
      queryKey: [...transactionImportQueries.rowLists(importId).queryKey, 'group', filters],
      queryFn: ({ signal }) => fetchAllRows({ importId, filters, signal }),
    });
  },
};
