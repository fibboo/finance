import type { ImportRow } from '../api/import-decisions';

export function readRowName(row: Readonly<ImportRow>): string {
  const name = [row.from_name, row.to_name].filter((value) => value !== null).join(' → ');
  return name;
}

export function readRowAmounts(row: Readonly<ImportRow>): string {
  const amount = [row.amount, row.currency].filter((value) => value !== null).join(' ');
  const isConverted =
    row.to_amount !== null && (row.to_amount !== row.amount || row.to_currency !== row.currency);
  const amounts = isConverted
    ? `${amount} → ${[row.to_amount, row.to_currency].filter((value) => value !== null).join(' ')}`
    : amount;
  return amounts;
}
