import { useMutation, useQuery } from '@tanstack/react-query';

import { LoadError } from '@/components/load-error/load-error';
import { accountMutations } from '@/features/accounts/api/account-mutations';
import { transactionImportMutations } from '@/features/transaction-imports/api/transaction-import-mutations';
import { transactionImportQueries } from '@/features/transaction-imports/api/transaction-import-queries';
import { BalanceChanges } from '@/features/transaction-imports/components/balance-changes';
import { ImportPreview } from '@/features/transaction-imports/components/import-preview';
import { ImportProblems } from '@/features/transaction-imports/components/import-problems';
import { ImportProgress } from '@/features/transaction-imports/components/import-progress';
import { ImportRunSummary } from '@/features/transaction-imports/components/import-run-summary';
import { PlannedEntities } from '@/features/transaction-imports/components/planned-entities';
import { PreviewStart } from '@/features/transaction-imports/components/preview-start';
import { RunErrors } from '@/features/transaction-imports/components/run-errors';
import { ApiError } from '@/lib/api-error';
import type { components } from '@/lib/api-schema';
import { CURRENCIES_LOAD_ERROR } from '@/lib/format-money';

import styles from '@/app/routes/transaction-import.module.css';
import { useBaseCurrency } from '@/app/use-base-currency';
import { useCurrencyMinorUnits } from '@/app/use-currency-minor-units';

function readRestoreError(error: Error | null): string | undefined {
  if (error === null) {
    return undefined;
  }

  const fieldMessages =
    error instanceof ApiError ? error.fieldErrors.map(({ message }) => message).join(' ') : '';
  const message = fieldMessages === '' ? error.message : fieldMessages;
  return message;
}

type ImportPreviewStepProps = Readonly<{
  transactionImport: components['schemas']['TransactionImport'];
  kinds: readonly components['schemas']['DictionaryItem'][];
  isPreviewPending: boolean;
  onPreview: () => void;
  onBack: () => void;
  onShowErrorRows: () => void;
}>;

export function ImportPreviewStep({
  transactionImport,
  kinds,
  isPreviewPending,
  onPreview,
  onBack,
  onShowErrorRows,
}: ImportPreviewStepProps) {
  const { id, status, preview } = transactionImport;
  const apply = useMutation(transactionImportMutations.run({ importId: id, run: 'apply' }));
  const restore = useMutation(accountMutations.restore([transactionImportQueries.all().queryKey]));
  const baseCurrency = useBaseCurrency();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const isRunning = status === 'PREVIEWING' || status === 'APPLYING';
  const errorRows = useQuery({
    ...transactionImportQueries.errorRows({ importId: id, computedAt: preview?.computed_at ?? '' }),
    enabled: !isRunning && preview !== null && preview.error_row_count > 0,
  });

  if (isRunning) {
    return (
      <div className={styles['split']}>
        <div className={styles['side']}>
          <ImportRunSummary
            isApplying={status === 'APPLYING'}
            fileName={transactionImport.file_name}
            rowCount={transactionImport.row_count}
          />
        </div>
        <div className={styles['main']}>
          <ImportProgress
            isApplying={status === 'APPLYING'}
            rowCount={transactionImport.row_count}
          />
        </div>
      </div>
    );
  }

  if (preview === null) {
    return (
      <PreviewStart
        isReady={transactionImport.is_ready_for_preview}
        isPending={isPreviewPending}
        onPreview={onPreview}
        onBack={onBack}
      />
    );
  }

  return (
    <div className={styles['split']}>
      <div className={styles['side']}>
        <ImportPreview
          preview={preview}
          isConfirmDisabled={apply.isPending || restore.isPending || isPreviewPending}
          isBackDisabled={apply.isPending}
          onConfirm={() => {
            apply.mutate();
          }}
          onBack={onBack}
          onShowErrorRows={onShowErrorRows}
        />
      </div>
      <div className={styles['main']}>
        {preview.error_row_count > 0 && errorRows.data !== undefined && (
          <RunErrors rows={errorRows.data} />
        )}
        {preview.import_errors.length > 0 && (
          <ImportProblems
            problems={preview.import_errors}
            restoringAccountId={restore.isPending ? restore.variables.account_id : undefined}
            restoreError={readRestoreError(restore.error)}
            onRestore={(accountId) => {
              restore.mutate({ account_id: accountId }, { onSuccess: onPreview });
            }}
          />
        )}
        {currencyMinorUnitsLoad.status === 'error' && (
          <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
        )}
        {baseCurrency !== undefined && currencyMinorUnitsLoad.status === 'success' && (
          <BalanceChanges
            balances={preview.balances}
            baseCurrency={baseCurrency}
            currencyMinorUnits={currencyMinorUnitsLoad.currencyMinorUnits}
          />
        )}
        <PlannedEntities groups={transactionImport.entities} kinds={kinds} />
      </div>
    </div>
  );
}
