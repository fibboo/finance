import type { components } from '@/lib/api-schema';

export type ImportGroup = components['schemas']['ImportEntityGroup'];
export type EntityDecision = components['schemas']['ImportEntityDecision'];
export type DuplicateDecision = components['schemas']['ImportDuplicateDecision'];
export type ImportRow = components['schemas']['TransactionImportRow'];
export type ImportDecisions = components['schemas']['ImportDecisionsRequest'];

export const DUPLICATES_ELEMENT_ID = 'import-duplicates';

export function readGroupElementId(group: Readonly<ImportGroup>): string {
  const elementId = `import-group-${encodeURIComponent(readGroupKey(group))}`;
  return elementId;
}

export function readGroupKey(group: Readonly<ImportGroup>): string {
  const key = JSON.stringify([group.kind, group.name, group.currency]);
  return key;
}

export function readDuplicateDecision({
  row,
  isKept,
}: Readonly<{ row: ImportRow; isKept: boolean }>): DuplicateDecision {
  const transactionId = row.duplicate_transaction_id;
  if (transactionId == null) {
    throw new Error(`Row ${String(row.row_number)} has no duplicate transaction.`);
  }

  const decision = {
    row_number: row.row_number,
    is_kept: isKept,
    duplicate_transaction_id: transactionId,
  };
  return decision;
}
