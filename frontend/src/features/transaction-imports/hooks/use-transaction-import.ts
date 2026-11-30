import { useQuery, type UseQueryResult } from '@tanstack/react-query';

import type { components } from '@/lib/api-schema';

import { isImportRunning, transactionImportQueries } from '../api/transaction-import-queries';

type TransactionImport = components['schemas']['TransactionImport'];

const RUN_POLLING_INTERVAL_MS = 2_000;

function isShown(transactionImport: TransactionImport | null | undefined): boolean {
  const isShownImport =
    transactionImport !== undefined &&
    transactionImport !== null &&
    transactionImport.status !== 'CANCELLED';
  return isShownImport;
}

export function useTransactionImport(
  importId: string | undefined,
): UseQueryResult<TransactionImport | null> {
  const current = useQuery(transactionImportQueries.current());
  const isDetailRead =
    importId !== undefined && current.data !== undefined && current.data?.id !== importId;
  const detailQuery = transactionImportQueries.detail(importId ?? '');
  const detail = useQuery({ ...detailQuery, enabled: isDetailRead });
  const isDetailFailed = detail.isError && detail.data === undefined;
  const isDetailShown =
    isDetailRead && (detail.isPending || isDetailFailed || isShown(detail.data));
  const shown = isDetailShown ? detail : current;
  const isRunning = isImportRunning(shown.data);
  useQuery({
    ...detailQuery,
    enabled: isRunning && isDetailShown,
    refetchInterval: RUN_POLLING_INTERVAL_MS,
  });
  useQuery({
    ...transactionImportQueries.current(),
    enabled: isRunning && !isDetailShown,
    refetchInterval: RUN_POLLING_INTERVAL_MS,
  });
  return shown;
}
