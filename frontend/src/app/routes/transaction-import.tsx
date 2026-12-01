import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';

import { LoadError } from '@/components/load-error/load-error';
import { Page } from '@/components/page/page';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { transactionImportMutations } from '@/features/transaction-imports/api/transaction-import-mutations';
import { transactionImportQueries } from '@/features/transaction-imports/api/transaction-import-queries';
import { FileUpload } from '@/features/transaction-imports/components/file-upload';
import { ImportIcon } from '@/features/transaction-imports/components/import-icon';
import { ImportRows } from '@/features/transaction-imports/components/import-rows';
import { ImportSummary } from '@/features/transaction-imports/components/import-summary';
import { TemplateDownloads } from '@/features/transaction-imports/components/template-downloads';

import styles from './transaction-import.module.css';

const importSteps = ['File', 'Match', 'Preview', 'Done'] as const;

export function Component() {
  const queryClient = useQueryClient();
  const currentImport = useQuery(transactionImportQueries.current());
  const dictionaries = useQuery({
    ...dictionaryQueries.accounting(),
    enabled: currentImport.data !== undefined && currentImport.data !== null,
  });
  const upload = useMutation(transactionImportMutations.upload(queryClient));
  const discard = useMutation(transactionImportMutations.discard(queryClient));
  const transactionImport = currentImport.data;
  const isRunning =
    transactionImport?.status === 'PREVIEWING' || transactionImport?.status === 'APPLYING';
  const isFileActionDisabled = upload.isPending || discard.isPending || isRunning;

  return (
    <Page
      title="Import"
      actions={
        <Link to="/transactions" className={styles['back']}>
          <ImportIcon icon="back" />
          Transactions
        </Link>
      }
    >
      <div className={styles['progress']}>
        <div className={styles['progressTrack']} aria-hidden="true" />
        <ol className={styles['progressSteps']} aria-label="Import steps">
          {importSteps.map((step) => (
            <li key={step} aria-current={step === 'File' ? 'step' : undefined}>
              {step !== 'File' && <ImportIcon icon="next" />}
              {step}
            </li>
          ))}
        </ol>
      </div>
      {currentImport.isPending && <p role="status">Loading import…</p>}
      {currentImport.isError && transactionImport === undefined && (
        <LoadError
          message="The import could not be loaded."
          onRetry={() => {
            void currentImport.refetch();
          }}
        />
      )}
      {transactionImport === null && (
        <div className={styles['split']}>
          <aside className={styles['side']}>
            <TemplateDownloads />
          </aside>
          <div className={styles['main']}>
            <FileUpload
              isReplacement={false}
              isDisabled={isFileActionDisabled}
              isPending={upload.isPending}
              fileName={upload.variables?.name}
              error={upload.error}
              onUpload={upload.mutate}
            />
          </div>
        </div>
      )}
      {transactionImport !== undefined && transactionImport !== null && (
        <div className={styles['split']}>
          <div className={styles['side']}>
            {isRunning && <p role="status">An import is running.</p>}
            <ImportSummary
              transactionImport={transactionImport}
              isDiscardDisabled={isFileActionDisabled}
              onDiscard={() => {
                upload.reset();
                discard.mutate(transactionImport.id);
              }}
              upload={
                <FileUpload
                  isReplacement
                  isDisabled={isFileActionDisabled}
                  isPending={upload.isPending}
                  fileName={upload.variables?.name}
                  error={upload.error}
                  onUpload={upload.mutate}
                />
              }
            />
          </div>
          <div className={styles['main']}>
            {dictionaries.isPending && <p role="status">Loading column labels…</p>}
            {dictionaries.isError && dictionaries.data === undefined && (
              <LoadError
                message="The column labels could not be loaded."
                onRetry={() => {
                  void dictionaries.refetch();
                }}
              />
            )}
            {dictionaries.data !== undefined && (
              <ImportRows
                key={transactionImport.id}
                transactionImport={transactionImport}
                columns={dictionaries.data.import_columns ?? []}
                transactionTypes={dictionaries.data.transaction_types}
              />
            )}
          </div>
        </div>
      )}
    </Page>
  );
}
