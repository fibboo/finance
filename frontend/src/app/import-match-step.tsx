import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { LoadError } from '@/components/load-error/load-error';
import { classificationQueries } from '@/features/accounts/api/classification-queries';
import { ClassificationChoice } from '@/features/accounts/components/classification-choice';
import {
  DUPLICATES_ELEMENT_ID,
  readDuplicateDecision,
  readGroupElementId,
  readGroupKey,
  type DuplicateDecision,
  type EntityDecision,
  type ImportGroup,
  type ImportDecisions,
  type ImportRow,
} from '@/features/transaction-imports/api/import-decisions';
import { transactionImportMutations } from '@/features/transaction-imports/api/transaction-import-mutations';
import { transactionImportQueries } from '@/features/transaction-imports/api/transaction-import-queries';
import { DuplicateRows } from '@/features/transaction-imports/components/duplicate-rows';
import type { ImportTypeChoice } from '@/features/transaction-imports/components/entity-decision';
import { EntityGroups } from '@/features/transaction-imports/components/entity-groups';
import { MatchSummary } from '@/features/transaction-imports/components/match-summary';
import { ApiError } from '@/lib/api-error';
import type { components } from '@/lib/api-schema';

import { ImportTransactionMatch } from '@/app/import-transaction-match';
import styles from '@/app/routes/transaction-import.module.css';
import { useImportMatchChoices } from '@/app/use-import-match-choices';

function ImportTypePicker({ kind, selectedId, registration, onChoose }: ImportTypeChoice) {
  const classificationKind = kind === 'MONEY_ACCOUNT' ? 'MONEY_ACCOUNT' : 'EXPENSE_CATEGORY';
  const queryClient = useQueryClient();
  const classifications = useQuery(classificationQueries.list(classificationKind));
  return (
    <ClassificationChoice
      classifications={classifications.data}
      isError={classifications.isError}
      registration={registration}
      onRetry={() => {
        void classifications.refetch();
      }}
      creation={{
        kind: classificationKind,
        selectedId,
        onChoose,
        onManageClosed: () => {
          void queryClient.invalidateQueries({ queryKey: transactionImportQueries.all().queryKey });
        },
      }}
    />
  );
}

type ImportMatchStepProps = Readonly<{
  transactionImport: components['schemas']['TransactionImport'];
  dictionaries: components['schemas']['AccountingDictionaries'];
  isPreviewPending: boolean;
  onBack: () => void;
  onPreview: () => void;
  onShowErrorRows: () => void;
}>;

export function ImportMatchStep({
  transactionImport,
  dictionaries,
  isPreviewPending,
  onBack,
  onPreview,
  onShowErrorRows,
}: ImportMatchStepProps) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const { id, entities, duplicate_row_count } = transactionImport;
  const { choices, accounts, locations } = useImportMatchChoices(dictionaries);
  const duplicatesQuery = useQuery({
    ...transactionImportQueries.duplicates(id),
    enabled: duplicate_row_count > 0,
  });
  const duplicates = duplicate_row_count === 0 ? [] : duplicatesQuery.data;
  const commit = useMutation(transactionImportMutations.decisions(id));
  const isCommitPending = useRef(false);
  const isSaving =
    commit.isPending ||
    isPreviewPending ||
    duplicates === undefined ||
    transactionImport.status !== 'REVIEW';
  const rejectedFields =
    commit.error instanceof ApiError
      ? commit.error.fieldErrors.map(({ message }) => message).join(' ')
      : '';
  const catalogsLoaded = accounts.data !== undefined && locations.data !== undefined;
  const firstGroupToDecide = choices.kinds
    .flatMap(({ key }) => entities.filter((entity) => entity.kind === key))
    .find(({ issue }) => issue !== null);
  const catalogsFailed =
    (accounts.isError && accounts.data === undefined) ||
    (locations.isError && locations.data === undefined);
  const catalogIsPending = accounts.isPending || locations.isPending;

  function saveDecisions(decisions: ImportDecisions) {
    isCommitPending.current = true;
    commit.mutate(decisions, {
      onSettled() {
        isCommitPending.current = false;
      },
    });
  }

  function showFirstNameToDecide(group: ImportGroup) {
    flushSync(() => {
      setOpenGroup(readGroupKey(group));
    });
    const element = document.getElementById(readGroupElementId(group));
    element?.scrollIntoView({ behavior: 'smooth' });
    element?.querySelector('button')?.focus({ preventScroll: true });
  }

  function showDuplicates() {
    const element = document.getElementById(DUPLICATES_ELEMENT_ID);
    element?.scrollIntoView({ behavior: 'smooth' });
    element?.querySelector('h2')?.focus({ preventScroll: true });
  }

  function saveEntity({
    group,
    decisions,
  }: Readonly<{ group: ImportGroup; decisions: readonly EntityDecision[] }>) {
    if (isSaving || isCommitPending.current) {
      return;
    }
    const groupKey = readGroupKey(group);
    const nextEntities = entities.flatMap((current) =>
      readGroupKey(current) === groupKey ? decisions : current.decisions,
    );
    const savedDuplicates = duplicates.flatMap((row) =>
      row.is_kept == null ? [] : [readDuplicateDecision({ row, isKept: row.is_kept })],
    );
    saveDecisions({ entities: nextEntities, duplicates: savedDuplicates });
  }

  function saveDuplicates({
    rows,
    isKept,
  }: Readonly<{ rows: readonly ImportRow[]; isKept: boolean }>) {
    if (isSaving || isCommitPending.current) {
      return;
    }
    const selections = new Set(rows.map(({ row_number }) => row_number));
    const nextDuplicates: DuplicateDecision[] = duplicates.flatMap((row) => {
      const choice = selections.has(row.row_number) ? isKept : row.is_kept;
      return choice == null ? [] : [readDuplicateDecision({ row, isKept: choice })];
    });
    saveDecisions({
      entities: entities.flatMap((group) => group.decisions),
      duplicates: nextDuplicates,
    });
  }

  function renderMatch(row: ImportRow) {
    return row.duplicate_transaction_id == null ? null : (
      <ImportTransactionMatch
        id={row.duplicate_transaction_id}
        transactionTypes={dictionaries.transaction_types}
      />
    );
  }

  return (
    <div className={styles['split']}>
      <div className={styles['side']}>
        <MatchSummary
          transactionImport={transactionImport}
          isSaving={commit.isPending}
          isPreviewPending={isPreviewPending}
          onBack={onBack}
          onPreview={onPreview}
          onShowNames={
            catalogsLoaded && firstGroupToDecide !== undefined
              ? () => {
                  showFirstNameToDecide(firstGroupToDecide);
                }
              : undefined
          }
          onShowDuplicates={
            duplicates !== undefined && duplicates.length > 0 ? showDuplicates : undefined
          }
          onShowErrorRows={onShowErrorRows}
        />
        {rejectedFields !== '' && (
          <p role="alert" className={styles['saveError']}>
            The decision was not saved: {rejectedFields}
          </p>
        )}
      </div>
      <div className={styles['main']}>
        {catalogIsPending && <p role="status">Loading entries…</p>}
        {catalogsFailed && (
          <LoadError
            message="The matching entries could not be loaded."
            onRetry={() => {
              if (accounts.isError) {
                void accounts.refetch();
              }
              if (locations.isError) {
                void locations.refetch();
              }
            }}
          />
        )}
        {catalogsLoaded && (
          <EntityGroups
            importId={id}
            groups={entities}
            choices={choices}
            isSaving={isSaving}
            renderTypeChoice={(choice) => <ImportTypePicker {...choice} />}
            openGroup={openGroup}
            onOpenGroup={setOpenGroup}
            onSave={saveEntity}
          />
        )}
        {duplicate_row_count > 0 && duplicatesQuery.isPending && (
          <p role="status">Loading duplicates…</p>
        )}
        {duplicatesQuery.isError && duplicates === undefined && (
          <LoadError
            message="The possible duplicates could not be loaded."
            onRetry={() => {
              void duplicatesQuery.refetch();
            }}
          />
        )}
        {duplicates !== undefined && (
          <DuplicateRows
            rows={duplicates}
            transactionTypes={dictionaries.transaction_types}
            isSaving={isSaving}
            onDecide={saveDuplicates}
            renderMatch={renderMatch}
          />
        )}
      </div>
    </div>
  );
}
