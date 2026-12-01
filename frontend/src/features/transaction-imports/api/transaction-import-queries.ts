import { queryOptions, type QueryClient } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import { ApiError, NOT_FOUND_STATUS } from '@/lib/api-error';
import type { components, operations } from '@/lib/api-schema';
import { readAllPages } from '@/lib/read-all-pages';

import type { ImportGroup, ImportRow } from './import-decisions';

type RowsParams = Readonly<{ importId: string; page: number; hasErrors: boolean }>;
type RowsQuery = NonNullable<
  operations['get_transaction_import_rows_accounting_transaction_imports__import_id__rows_get']['parameters']['query']
>;

type TransactionImport = components['schemas']['TransactionImport'];

const ROW_PAGE_SIZE = 100;
const IMPORTS_KEY = ['transaction-imports'] as const;
const CURRENT_KEY = [...IMPORTS_KEY, 'current'] as const;

export function isImportRunning(transactionImport: TransactionImport | null | undefined): boolean {
  const isRunning =
    transactionImport?.status === 'PREVIEWING' || transactionImport?.status === 'APPLYING';
  return isRunning;
}

export function isImportMatchable(transactionImport: TransactionImport): boolean {
  const isMatchable =
    transactionImport.file_error_row_count === 0 || transactionImport.entities.length > 0;
  return isMatchable;
}

export function isImportPreviewable(transactionImport: TransactionImport): boolean {
  const isPreviewable =
    transactionImport.is_ready_for_preview || transactionImport.preview !== null;
  return isPreviewable;
}

async function refreshLedgerAfterApply({
  client,
  previous,
  next,
}: Readonly<{
  client: QueryClient;
  previous: TransactionImport | null | undefined;
  next: TransactionImport | null;
}>): Promise<void> {
  if (next?.status !== 'APPLIED' || previous?.status === 'APPLIED') {
    return;
  }

  await client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== IMPORTS_KEY[0] });
}

async function fetchImport({
  importId,
  signal,
}: Readonly<{ importId: string; signal: AbortSignal }>): Promise<TransactionImport | null> {
  try {
    const transactionImport = readData(
      await apiClient.GET('/accounting/transaction-imports/{import_id}', {
        params: { path: { import_id: importId } },
        signal,
      }),
    );
    return transactionImport;
  } catch (error) {
    if (error instanceof ApiError && error.status === NOT_FOUND_STATUS) {
      return null;
    }
    throw error;
  }
}

async function fetchCurrentImport(signal: AbortSignal): Promise<TransactionImport | null> {
  try {
    const transactionImport = readData(
      await apiClient.GET('/accounting/transaction-imports/current', { signal }),
    );
    return transactionImport;
  } catch (error) {
    if (error instanceof ApiError && error.status === NOT_FOUND_STATUS) {
      return null;
    }
    throw error;
  }
}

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
  all() {
    return { queryKey: IMPORTS_KEY };
  },
  current() {
    return queryOptions({
      queryKey: CURRENT_KEY,
      async queryFn({ client, queryKey, signal }) {
        const previous = client.getQueryData<TransactionImport | null>(queryKey);
        const openImport = await fetchCurrentImport(signal);
        const isApplyShown =
          previous != null && (previous.status === 'APPLYING' || previous.status === 'APPLIED');
        const appliedImport =
          isApplyShown && openImport?.id !== previous.id
            ? await fetchImport({ importId: previous.id, signal })
            : null;
        const transactionImport = appliedImport?.status === 'APPLIED' ? appliedImport : openImport;
        await refreshLedgerAfterApply({ client, previous, next: transactionImport });
        return transactionImport;
      },
    });
  },
  detail(importId: string) {
    return queryOptions({
      queryKey: [...IMPORTS_KEY, importId, 'detail'],
      async queryFn({ client, queryKey, signal }) {
        const previous = client.getQueryData<TransactionImport | null>(queryKey);
        const transactionImport = await fetchImport({ importId, signal });
        await refreshLedgerAfterApply({ client, previous, next: transactionImport });
        return transactionImport;
      },
    });
  },
  rowLists(importId: string) {
    return { queryKey: [...IMPORTS_KEY, importId, 'rows'] as const };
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
  errorRows({ importId, computedAt }: Readonly<{ importId: string; computedAt: string }>) {
    return queryOptions({
      queryKey: [...transactionImportQueries.rowLists(importId).queryKey, 'errors', computedAt],
      queryFn: ({ signal }) => fetchAllRows({ importId, filters: { has_errors: true }, signal }),
    });
  },
  duplicates(importId: string) {
    return queryOptions({
      queryKey: [...transactionImportQueries.rowLists(importId).queryKey, 'duplicates'],
      queryFn: ({ signal }) => fetchAllRows({ importId, filters: { is_duplicate: true }, signal }),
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
