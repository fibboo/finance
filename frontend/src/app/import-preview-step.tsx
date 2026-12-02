import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { FormProvider, useForm, useWatch } from 'react-hook-form';

import { LoadError } from '@/components/load-error/load-error';
import { accountMutations } from '@/features/accounts/api/account-mutations';
import { transactionImportMutations } from '@/features/transaction-imports/api/transaction-import-mutations';
import { transactionImportQueries } from '@/features/transaction-imports/api/transaction-import-queries';
import { readDuplicateDecision } from '@/features/transaction-imports/api/import-decisions';
import { BalanceChanges } from '@/features/transaction-imports/components/balance-changes';
import { ImportPreview } from '@/features/transaction-imports/components/import-preview';
import { ImportProblems } from '@/features/transaction-imports/components/import-problems';
import { ImportProgress } from '@/features/transaction-imports/components/import-progress';
import { ImportRunSummary } from '@/features/transaction-imports/components/import-run-summary';
import { PlannedEntities } from '@/features/transaction-imports/components/planned-entities';
import { PreviewStart } from '@/features/transaction-imports/components/preview-start';
import { RunErrors } from '@/features/transaction-imports/components/run-errors';
import {
  type BalanceAccount,
  type BalanceDecisions,
  type BalanceDecisionsInput,
  createBalanceDecisionsSchema,
  hasBalanceChanges,
  readBalanceDecisionValues,
} from '@/features/transaction-imports/schemas/balance-decisions';
import { ApiError } from '@/lib/api-error';
import type { components } from '@/lib/api-schema';
import { CURRENCIES_LOAD_ERROR, readMinorUnits } from '@/lib/format-money';

import styles from '@/app/routes/transaction-import.module.css';
import { useBaseCurrency } from '@/app/use-base-currency';
import { useCurrencyMinorUnits } from '@/app/use-currency-minor-units';

function readErrorText(error: Error | null): string | undefined {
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
  const saveBalances = useMutation(transactionImportMutations.decisions(id));
  const baseCurrency = useBaseCurrency();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const isRunning = status === 'PREVIEWING' || status === 'APPLYING';
  const errorRows = useQuery({
    ...transactionImportQueries.errorRows({ importId: id, computedAt: preview?.computed_at ?? '' }),
    enabled: !isRunning && preview !== null && preview.error_row_count > 0,
  });
  const duplicatesQuery = useQuery({
    ...transactionImportQueries.duplicates(id),
    enabled: !isRunning && preview !== null && transactionImport.duplicate_row_count > 0,
  });
  const duplicates = transactionImport.duplicate_row_count === 0 ? [] : duplicatesQuery.data;
  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const baseMinorUnits =
    currencyMinorUnits === undefined || baseCurrency === undefined
      ? 0
      : readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const accounts: readonly BalanceAccount[] =
    currencyMinorUnits === undefined || preview === null
      ? []
      : preview.balances
          .filter(({ is_active }) => is_active)
          .map((balance) => ({
            balance,
            minorUnits: readMinorUnits({ currencyMinorUnits, currency: balance.currency }),
          }));
  const form = useForm<BalanceDecisionsInput, unknown, BalanceDecisions>({
    resolver: zodResolver(
      createBalanceDecisionsSchema({
        accounts,
        baseMinorUnits,
      }),
    ),
    values: readBalanceDecisionValues({
      accounts,
      decisions: transactionImport.balance_decisions,
      baseMinorUnits,
    }),
    resetOptions: { keepDirtyValues: true },
  });
  const balanceValues = useWatch({ control: form.control, name: 'balances' });
  const hasChangedBalances =
    currencyMinorUnits !== undefined &&
    hasBalanceChanges({
      accounts,
      values: balanceValues,
      decisions: transactionImport.balance_decisions,
    });
  const isSaving =
    saveBalances.isPending || isPreviewPending || duplicates === undefined || status !== 'REVIEW';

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
          isConfirmDisabled={
            apply.isPending || restore.isPending || saveBalances.isPending || isPreviewPending
          }
          isBackDisabled={apply.isPending}
          hasChangedBalances={hasChangedBalances}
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
            restoreError={readErrorText(restore.error)}
            onRestore={(accountId) => {
              restore.mutate({ account_id: accountId }, { onSuccess: onPreview });
            }}
          />
        )}
        {currencyMinorUnitsLoad.status === 'error' && (
          <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
        )}
        {duplicatesQuery.isError && duplicates === undefined && (
          <LoadError
            message="The possible duplicates could not be loaded."
            onRetry={() => {
              void duplicatesQuery.refetch();
            }}
          />
        )}
        {baseCurrency !== undefined && currencyMinorUnits !== undefined && (
          <FormProvider {...form}>
            <BalanceChanges
              balances={preview.balances}
              accounts={accounts}
              adjustmentDate={preview.adjustment_date}
              baseCurrency={baseCurrency}
              currencyMinorUnits={currencyMinorUnits}
              isChanged={hasChangedBalances}
              isSaving={isSaving}
              saveError={readErrorText(saveBalances.error)}
              onSave={(event) => {
                void form.handleSubmit((balances) => {
                  if (isSaving) {
                    return;
                  }
                  saveBalances.mutate(
                    {
                      entities: transactionImport.entities.flatMap((group) => group.decisions),
                      duplicates: duplicates.flatMap((row) =>
                        row.is_kept == null
                          ? []
                          : [readDuplicateDecision({ row, isKept: row.is_kept })],
                      ),
                      balances,
                    },
                    { onSuccess: onPreview },
                  );
                })(event);
              }}
            />
          </FormProvider>
        )}
        <PlannedEntities groups={transactionImport.entities} kinds={kinds} />
      </div>
    </div>
  );
}
