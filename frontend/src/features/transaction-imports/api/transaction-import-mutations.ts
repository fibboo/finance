import { mutationOptions, type QueryClient } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import type { components } from '@/lib/api-schema';
import { INLINE_MUTATION_ERROR_META } from '@/lib/query-meta';

import type { ImportDecisions } from './import-decisions';
import { saveFile } from './save-file';
import { transactionImportQueries } from './transaction-import-queries';

type ImportFileFormat = components['schemas']['ImportFileFormat'];
type TransactionImport = components['schemas']['TransactionImport'];

async function refreshCurrentImport({
  queryClient,
  transactionImport,
}: Readonly<{
  queryClient: QueryClient;
  transactionImport: TransactionImport | null;
}>): Promise<void> {
  const { queryKey } = transactionImportQueries.current();
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, transactionImport);
  if (transactionImport !== null) {
    queryClient.setQueryData(
      transactionImportQueries.detail(transactionImport.id).queryKey,
      transactionImport,
    );
  }
  await queryClient.invalidateQueries({ queryKey });
}

async function startRun({
  importId,
  run,
}: Readonly<{ importId: string; run: 'preview' | 'apply' }>): Promise<TransactionImport> {
  const params = { params: { path: { import_id: importId } } };
  const response =
    run === 'preview'
      ? await apiClient.POST('/accounting/transaction-imports/{import_id}/preview', params)
      : await apiClient.POST('/accounting/transaction-imports/{import_id}/apply', params);
  const transactionImport = readData(response);
  return transactionImport;
}

export const transactionImportMutations = {
  template() {
    return mutationOptions({
      async mutationFn(fileFormat: ImportFileFormat) {
        const download = await apiClient.GET('/accounting/transaction-imports/template', {
          params: { query: { file_format: fileFormat } },
          parseAs: 'blob',
        });
        saveFile({
          blob: readData(download),
          disposition: download.response.headers.get('Content-Disposition'),
        });
      },
    });
  },
  upload(queryClient: QueryClient) {
    return mutationOptions({
      meta: INLINE_MUTATION_ERROR_META,
      async mutationFn(file: File) {
        return readData(
          await apiClient.POST('/accounting/transaction-imports', {
            body: { file: file.name },
            bodySerializer() {
              const body = new FormData();
              body.append('file', file);
              return body;
            },
          }),
        );
      },
      onSuccess: (transactionImport) => refreshCurrentImport({ queryClient, transactionImport }),
    });
  },
  discard(queryClient: QueryClient) {
    return mutationOptions({
      async mutationFn(importId: string) {
        await apiClient.DELETE('/accounting/transaction-imports/{import_id}', {
          params: { path: { import_id: importId } },
        });
      },
      onSuccess: (_result, importId) => {
        queryClient.setQueryData(transactionImportQueries.detail(importId).queryKey, null);
        return refreshCurrentImport({ queryClient, transactionImport: null });
      },
    });
  },
  decisions(importId: string) {
    return mutationOptions({
      scope: { id: importId },
      async mutationFn(body: ImportDecisions) {
        const result = readData(
          await apiClient.PUT('/accounting/transaction-imports/{import_id}/decisions', {
            params: { path: { import_id: importId } },
            body,
          }),
        );
        return result;
      },
      async onSuccess(transactionImport, _body, _result, { client }) {
        const rows = transactionImportQueries.rowLists(importId);
        await Promise.all([
          refreshCurrentImport({ queryClient: client, transactionImport }),
          client.invalidateQueries(rows),
        ]);
      },
    });
  },
  run({ importId, run }: Readonly<{ importId: string; run: 'preview' | 'apply' }>) {
    return mutationOptions({
      scope: { id: importId },
      mutationFn: () => startRun({ importId, run }),
      onSuccess: (transactionImport, _variables, _result, { client }) =>
        refreshCurrentImport({ queryClient: client, transactionImport }),
      onError: (_error, _variables, _result, { client }) =>
        client.invalidateQueries(transactionImportQueries.all()),
    });
  },
  report() {
    return mutationOptions({
      async mutationFn(importId: string) {
        const download = await apiClient.GET('/accounting/transaction-imports/{import_id}/report', {
          params: { path: { import_id: importId } },
          parseAs: 'blob',
        });
        saveFile({
          blob: readData(download),
          disposition: download.response.headers.get('Content-Disposition'),
        });
      },
    });
  },
};
