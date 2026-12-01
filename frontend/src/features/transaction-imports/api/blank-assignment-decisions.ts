import { importEntityDecisionColumnAnyOf0Values, importMatchIssueValues } from '@/lib/api-schema';

import type { EntityDecision, ImportGroup, ImportRow } from './import-decisions';

type Column = NonNullable<EntityDecision['column']>;

export type BlankAssignmentCell = Readonly<{
  row: ImportRow;
  column: Column;
  key: string;
  assigned: EntityDecision | undefined;
  hasAccountConflict: boolean;
}>;

const matchErrorCodes = new Set<string>([...importMatchIssueValues, 'SAME_ACCOUNT']);

function readDecision({
  decisions,
  rowNumber,
  column,
}: Readonly<{ decisions: readonly EntityDecision[]; rowNumber: number; column: Column }>):
  EntityDecision | undefined {
  const decision = decisions.find(
    (decision) =>
      (decision.column == null || decision.column === column) &&
      (decision.row_numbers == null || decision.row_numbers.includes(rowNumber)),
  );
  return decision;
}

function readCellKey({
  rowNumber,
  column,
}: Readonly<{ rowNumber: number; column: Column }>): string {
  const key = `${String(rowNumber)}:${column}`;
  return key;
}

function scopeDecision({
  decision,
  cells,
}: Readonly<{
  decision: EntityDecision;
  cells: readonly BlankAssignmentCell[];
}>): EntityDecision[] {
  const scopes = importEntityDecisionColumnAnyOf0Values.flatMap((column) => {
    const row_numbers = cells
      .filter((cell) => cell.column === column)
      .map(({ row }) => row.row_number);
    return row_numbers.length === 0 ? [] : [{ ...decision, column, row_numbers }];
  });
  return scopes;
}

export function readBlankAssignments({
  rows,
  group,
}: Readonly<{ rows: readonly ImportRow[]; group: ImportGroup }>): BlankAssignmentCell[] {
  const assignments = rows.flatMap((row) => {
    const roles: Column[] = [];
    const type = row.transaction_type;
    if (
      (type === 'EXPENSE' || type === 'TRANSFER' || type === 'ADJUSTMENT') &&
      row.from_name === null &&
      row.currency === group.currency
    ) {
      roles.push('FROM');
    }
    if (
      (type === 'INCOME' || type === 'TRANSFER') &&
      row.to_name === null &&
      row.to_currency === group.currency
    ) {
      roles.push('TO');
    }
    const hasAccountConflict = row.errors.some(({ code }) => code === 'SAME_ACCOUNT');
    return roles
      .filter(
        (column) =>
          !row.errors.some((error) => error.column === column && !matchErrorCodes.has(error.code)),
      )
      .map((column) => ({
        row,
        column,
        key: readCellKey({ rowNumber: row.row_number, column }),
        assigned: readDecision({ decisions: group.decisions, rowNumber: row.row_number, column }),
        hasAccountConflict,
      }));
  });
  return assignments;
}

export function createsTransferAccountConflict({
  cells,
  groups,
  accountId,
}: Readonly<{
  cells: readonly BlankAssignmentCell[];
  groups: readonly ImportGroup[];
  accountId: string;
}>): boolean {
  const keys = new Set(cells.map(({ key }) => key));
  const hasConflict = cells.some(({ row, column }) => {
    if (row.transaction_type !== 'TRANSFER') {
      return false;
    }
    const otherColumn = column === 'FROM' ? 'TO' : 'FROM';
    if (keys.has(readCellKey({ rowNumber: row.row_number, column: otherColumn }))) {
      return true;
    }
    const otherName =
      (otherColumn === 'FROM' ? row.from_name : row.to_name)?.trim().toLowerCase() ?? null;
    const otherCurrency = otherColumn === 'FROM' ? row.currency : row.to_currency;
    const otherGroup = groups.find(
      (group) =>
        group.kind === 'MONEY_ACCOUNT' &&
        group.currency === otherCurrency &&
        (group.name?.trim().toLowerCase() ?? null) === otherName,
    );
    const otherDecision = readDecision({
      decisions: otherGroup?.decisions ?? [],
      rowNumber: row.row_number,
      column: otherColumn,
    });
    return otherDecision?.entity_id === accountId;
  });
  return hasConflict;
}

export function replaceBlankAssignments({
  group,
  assignments,
  cells,
  accountId,
  isAllRemaining,
}: Readonly<{
  group: ImportGroup;
  assignments: readonly BlankAssignmentCell[];
  cells: readonly BlankAssignmentCell[];
  accountId: string;
  isAllRemaining: boolean;
}>): EntityDecision[] {
  const decision = {
    kind: group.kind,
    name: group.name,
    currency: group.currency,
    action: 'USE_EXISTING',
    entity_id: accountId,
  } as const;
  if (isAllRemaining && group.decisions.length === 0) {
    return [decision];
  }

  const replaced = new Set(cells.map(({ key }) => key));
  const editedDecisions = new Set(cells.map(({ assigned }) => assigned));
  const retained = group.decisions.flatMap((previous) =>
    editedDecisions.has(previous)
      ? scopeDecision({
          decision: previous,
          cells: assignments.filter(
            ({ assigned, key }) => assigned === previous && !replaced.has(key),
          ),
        })
      : [previous],
  );
  return [...retained, ...scopeDecision({ decision, cells })];
}
