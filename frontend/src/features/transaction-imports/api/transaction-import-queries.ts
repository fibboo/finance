import { queryOptions } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import { ApiError, NOT_FOUND_STATUS } from '@/lib/api-error';

type RowsParams = Readonly<{ importId: string; page: number; hasErrors: boolean }>;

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
  rows({ importId, page, hasErrors }: RowsParams) {
    return queryOptions({
      queryKey: ['transaction-imports', importId, 'rows', { page, hasErrors }],
      async queryFn({ signal }) {
        return readData(
          await apiClient.GET('/accounting/transaction-imports/{import_id}/rows', {
            params: {
              path: { import_id: importId },
              query: { page, ...(hasErrors && { has_errors: true }) },
            },
            signal,
          }),
        );
      },
    });
  },
};
