import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';

import { ImportMatchStep } from '@/app/import-match-step';
import { ImportPreviewStep } from '@/app/import-preview-step';
import { LoadError } from '@/components/load-error/load-error';
import { Page } from '@/components/page/page';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import {
  readImportId,
  readImportStep,
  writeImportRowParams,
  writeImportStep,
  type ImportStep,
} from '@/features/transaction-imports/api/import-row-params';
import {
  isImportMatchable,
  isImportPreviewable,
  isImportRunning,
  transactionImportQueries,
} from '@/features/transaction-imports/api/transaction-import-queries';
import { transactionImportMutations } from '@/features/transaction-imports/api/transaction-import-mutations';
import { FileUpload } from '@/features/transaction-imports/components/file-upload';
import { ImportFailure } from '@/features/transaction-imports/components/import-failure';
import { ImportIcon } from '@/features/transaction-imports/components/import-icon';
import { ImportResult } from '@/features/transaction-imports/components/import-result';
import { ImportRows } from '@/features/transaction-imports/components/import-rows';
import { ImportSummary } from '@/features/transaction-imports/components/import-summary';
import { TemplateDownloads } from '@/features/transaction-imports/components/template-downloads';
import { useTransactionImport } from '@/features/transaction-imports/hooks/use-transaction-import';
import { writeImportTransactionsSearch } from '@/features/transactions/api/transaction-filters';
import type { components } from '@/lib/api-schema';

import styles from './transaction-import.module.css';

const importSteps = [
  { step: 'file', label: 'File' },
  { step: 'match', label: 'Match' },
  { step: 'preview', label: 'Preview' },
  { step: 'done', label: 'Done' },
] as const;

function readIsStepAvailable({
  transactionImport,
  step,
}: Readonly<{
  transactionImport: components['schemas']['TransactionImport'] | null | undefined;
  step: ImportStep;
}>): boolean {
  if (
    transactionImport == null ||
    isImportRunning(transactionImport) ||
    transactionImport.status === 'APPLIED'
  ) {
    return false;
  }

  const isAvailable =
    step === 'file' ||
    (step === 'match' && isImportMatchable(transactionImport)) ||
    (step === 'preview' && isImportPreviewable(transactionImport));
  return isAvailable;
}

export function Component() {
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const currentImport = useTransactionImport(readImportId(searchParams));
  const dictionaries = useQuery({
    ...dictionaryQueries.accounting(),
    enabled: currentImport.data !== undefined && currentImport.data !== null,
  });
  const upload = useMutation(transactionImportMutations.upload(queryClient));
  const discard = useMutation(transactionImportMutations.discard(queryClient));
  const transactionImport = currentImport.data;
  const preview = useMutation(
    transactionImportMutations.run({ importId: transactionImport?.id ?? '', run: 'preview' }),
  );
  const isRunning = isImportRunning(transactionImport);
  const [shownRunImportId, setShownRunImportId] = useState<string | undefined>();
  if (isRunning && transactionImport != null && transactionImport.id !== shownRunImportId) {
    setShownRunImportId(transactionImport.id);
  }
  const requestedStep =
    transactionImport == null
      ? 'file'
      : transactionImport.id === shownRunImportId
        ? 'preview'
        : (readImportStep({ searchParams, importId: transactionImport.id }) ??
          (transactionImport.file_error_row_count === 0 ? 'match' : 'file'));
  const step =
    transactionImport?.status === 'APPLIED'
      ? 'done'
      : isRunning
        ? 'preview'
        : requestedStep === 'preview' &&
            transactionImport != null &&
            !isImportPreviewable(transactionImport)
          ? 'match'
          : requestedStep;
  const currentIndex = importSteps.findIndex((importStep) => importStep.step === step);
  const isFileActionDisabled = upload.isPending || discard.isPending || isRunning;
  const failure =
    transactionImport?.status === 'REVIEW' && transactionImport.failure !== null
      ? transactionImport.failure
      : undefined;

  function startPreview() {
    preview.mutate(undefined, {
      onSuccess: () => {
        showStep('preview');
      },
    });
  }

  function showErrorRows() {
    setShownRunImportId(undefined);
    if (transactionImport != null) {
      const importId = transactionImport.id;
      setSearchParams(
        writeImportRowParams({
          searchParams: writeImportStep({ searchParams, importId, step: 'file' }),
          importId,
          page: 1,
          hasErrors: true,
        }),
      );
    }
  }

  function showStep(nextStep: ImportStep) {
    setShownRunImportId(undefined);
    if (transactionImport != null) {
      setSearchParams(
        writeImportStep({ searchParams, importId: transactionImport.id, step: nextStep }),
      );
    }
  }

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
      <div className={styles['progress']} data-step={step}>
        <div className={styles['progressTrack']} aria-hidden="true" />
        <ol className={styles['progressSteps']} aria-label="Import steps">
          {importSteps.map(({ step: importStep, label }, index) => (
            <li
              key={importStep}
              aria-current={importStep === step ? 'step' : undefined}
              data-complete={index < currentIndex}
            >
              {importStep !== 'done' &&
              importStep !== step &&
              !preview.isPending &&
              transactionImport != null &&
              readIsStepAvailable({ transactionImport, step: importStep }) ? (
                <Link
                  className={styles['stepLink']}
                  to={{
                    search: writeImportStep({
                      searchParams,
                      importId: transactionImport.id,
                      step: importStep,
                    }).toString(),
                  }}
                  onClick={() => {
                    setShownRunImportId(undefined);
                  }}
                >
                  {importStep !== 'file' && <ImportIcon icon="next" />}
                  {label}
                </Link>
              ) : (
                <>
                  {importStep !== 'file' && <ImportIcon icon="next" />}
                  {label}
                </>
              )}
            </li>
          ))}
        </ol>
      </div>
      {failure !== undefined && <ImportFailure failure={failure} />}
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
      {transactionImport != null && step === 'match' && dictionaries.data !== undefined && (
        <ImportMatchStep
          key={transactionImport.id}
          transactionImport={transactionImport}
          dictionaries={dictionaries.data}
          isPreviewPending={preview.isPending}
          onBack={() => {
            showStep('file');
          }}
          onPreview={startPreview}
          onShowErrorRows={showErrorRows}
        />
      )}
      {step === 'match' && dictionaries.isPending && <p role="status">Loading matching labels…</p>}
      {step === 'match' && dictionaries.isError && dictionaries.data === undefined && (
        <LoadError
          message="The matching labels could not be loaded."
          onRetry={() => {
            void dictionaries.refetch();
          }}
        />
      )}
      {transactionImport != null && step === 'preview' && (
        <ImportPreviewStep
          transactionImport={transactionImport}
          kinds={dictionaries.data?.import_entity_kinds ?? []}
          isPreviewPending={preview.isPending}
          onPreview={startPreview}
          onBack={() => {
            showStep('match');
          }}
          onShowErrorRows={showErrorRows}
        />
      )}
      {transactionImport != null && step === 'done' && (
        <ImportResult
          result={transactionImport.result}
          transactionsHref={`/transactions?${writeImportTransactionsSearch(transactionImport.id).toString()}`}
          onImportAnother={() => {
            queryClient.setQueryData(transactionImportQueries.current().queryKey, null);
            setSearchParams(new URLSearchParams());
          }}
        />
      )}
      {transactionImport != null && step === 'file' && (
        <div className={styles['split']}>
          <div className={styles['side']}>
            {isRunning && <p role="status">An import is running.</p>}
            <ImportSummary
              transactionImport={transactionImport}
              isDiscardDisabled={isFileActionDisabled}
              onMatch={() => {
                showStep('match');
              }}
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
