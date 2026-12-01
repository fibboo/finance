import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

import { LoadError } from '@/components/load-error/load-error';
import { toDateText } from '@/lib/format-date';

import {
  createsTransferAccountConflict,
  readBlankAssignments,
  replaceBlankAssignments,
  type BlankAssignmentCell,
} from '../api/blank-assignment-decisions';
import type { EntityDecision, ImportGroup } from '../api/import-decisions';
import { transactionImportQueries } from '../api/transaction-import-queries';
import styles from './blank-assignment.module.css';
import type { ImportEntityOption } from './entity-decision';
import controls from './import-controls.module.css';

type BlankAssignmentProps = Readonly<{
  importId: string;
  group: ImportGroup;
  groups: readonly ImportGroup[];
  options: readonly ImportEntityOption[];
  isSaving: boolean;
  onSave: (decisions: readonly EntityDecision[]) => void;
}>;

export function BlankAssignment({
  importId,
  group,
  groups,
  options,
  isSaving,
  onSave,
}: BlankAssignmentProps) {
  const groupRows = useQuery(transactionImportQueries.groupRows({ importId, group }));
  const [selectedKeys, setSelectedKeys] = useState<readonly string[]>([]);
  const [accountId, setAccountId] = useState('');
  const assignments = readBlankAssignments({ rows: groupRows.data ?? [], group });
  const remaining = assignments.filter(({ assigned }) => assigned === undefined);
  const selected = assignments.filter(
    ({ key, assigned, hasAccountConflict }) =>
      (assigned === undefined || hasAccountConflict) && selectedKeys.includes(key),
  );
  const canApply = accountId !== '' && options.some(({ id }) => id === accountId) && !isSaving;
  const hasSelectedConflict =
    canApply && createsTransferAccountConflict({ cells: selected, groups, accountId });
  const hasRemainingConflict =
    canApply && createsTransferAccountConflict({ cells: remaining, groups, accountId });
  const canApplySelected = canApply && selected.length > 0 && !hasSelectedConflict;
  const canApplyRemaining = canApply && remaining.length > 0 && !hasRemainingConflict;

  function apply({
    cells,
    isAllRemaining,
  }: Readonly<{ cells: readonly BlankAssignmentCell[]; isAllRemaining: boolean }>) {
    onSave(replaceBlankAssignments({ group, assignments, cells, accountId, isAllRemaining }));
    setSelectedKeys([]);
  }

  return (
    <div className={styles['blank']}>
      <p className={controls['text']}>
        These rows have no money account in the file. Pick an account and apply it.
      </p>
      <div className={styles['blankBar']}>
        <label className={styles['field']}>
          Account
          <select
            disabled={isSaving}
            value={accountId}
            onChange={(event) => {
              setAccountId(event.currentTarget.value);
            }}
          >
            <option value="">Choose an account</option>
            {options.map(({ id, name, currency }) => (
              <option key={id} value={id}>
                {name}
                {currency !== null ? ` · ${currency}` : ''}
              </option>
            ))}
          </select>
        </label>
        <div className={controls['buttons']}>
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={!canApplySelected}
            onClick={() => {
              apply({ cells: selected, isAllRemaining: false });
            }}
          >
            Apply to selected ({selected.length})
          </button>
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={!canApplyRemaining}
            onClick={() => {
              apply({ cells: remaining, isAllRemaining: true });
            }}
          >
            Apply to remaining ({remaining.length})
          </button>
        </div>
      </div>
      {(hasSelectedConflict || hasRemainingConflict) && (
        <p className={controls['text']} role="status">
          A transfer needs two different accounts. Select one side at a time.
        </p>
      )}
      {groupRows.isPending && <p role="status">Loading rows…</p>}
      {groupRows.isError && groupRows.data === undefined && (
        <LoadError
          message="The account rows could not be loaded."
          onRetry={() => {
            void groupRows.refetch();
          }}
        />
      )}
      <ul className={styles['blankRows']}>
        {assignments.map(({ row, key, column, assigned, hasAccountConflict }) => {
          const account =
            options.find(({ id }) => id === assigned?.entity_id)?.name ??
            assigned?.new_entity?.name ??
            'No account';
          const from = column === 'FROM' ? account : (row.from_name ?? 'No account');
          const to = column === 'TO' ? account : row.to_name;
          const amount = column === 'TO' ? row.to_amount : row.amount;
          return (
            <li key={key}>
              <label className={styles['blankRow']}>
                <input
                  type="checkbox"
                  aria-label={`Row ${String(row.row_number)} ${column === 'FROM' ? 'From' : 'To'}`}
                  disabled={isSaving || (assigned !== undefined && !hasAccountConflict)}
                  checked={
                    (assigned === undefined || hasAccountConflict) && selectedKeys.includes(key)
                  }
                  onChange={(event) => {
                    if (event.currentTarget.checked) {
                      setSelectedKeys([...selectedKeys, key]);
                    } else {
                      setSelectedKeys(selectedKeys.filter((current) => current !== key));
                    }
                  }}
                />
                <span className={controls['muted']}>{row.row_number}</span>
                <span className={styles['blankText']}>
                  <span className={styles['blankTitle']}>
                    {from}
                    {to !== null && ` → ${to}`}
                  </span>
                  <span className={controls['muted']}>
                    {row.transaction_date === null ? '' : toDateText(row.transaction_date)}
                  </span>
                </span>
                <span className={styles['blankAmount']}>
                  {amount === null ? '' : `${amount} ${group.currency ?? ''}`.trim()}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
