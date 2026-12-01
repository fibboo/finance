import { toDateText } from '@/lib/format-date';

import type { ImportRow } from '../api/import-decisions';
import { ImportIcon } from './import-icon';
import styles from './run-errors.module.css';

type RunErrorsProps = Readonly<{ rows: readonly ImportRow[] }>;

type ErrorGroup = Readonly<{ message: string; rows: readonly ImportRow[] }>;

function readErrorGroups(rows: readonly ImportRow[]): ErrorGroup[] {
  const groups = new Map<string, ImportRow[]>();
  for (const row of rows) {
    for (const message of new Set(row.errors.map((error) => error.message))) {
      groups.set(message, [...(groups.get(message) ?? []), row]);
    }
  }
  const errorGroups = [...groups.entries()]
    .map(([message, groupRows]) => ({ message, rows: groupRows }))
    .toSorted((first, second) => second.rows.length - first.rows.length);
  return errorGroups;
}

function readRowDetails(row: Readonly<ImportRow>): string {
  const amount = [row.amount, row.currency].filter((value) => value !== null).join(' ');
  const details = [row.transaction_date === null ? null : toDateText(row.transaction_date), amount]
    .filter((value) => value !== null && value !== '')
    .join(' · ');
  return details;
}

export function RunErrors({ rows }: RunErrorsProps) {
  const groups = readErrorGroups(rows);
  if (groups.length === 0) {
    return null;
  }

  return (
    <section className={styles['card']} aria-labelledby="run-errors-title">
      <h2 id="run-errors-title" className={styles['title']}>
        <ImportIcon icon="warning" />
        Rows with errors
      </h2>
      <ul className={styles['groups']}>
        {groups.map((group) => (
          <li key={group.message}>
            <details className={styles['group']}>
              <summary className={styles['summary']}>
                <span className={styles['count']}>{group.rows.length} ×</span>
                {group.message}
              </summary>
              <ul className={styles['rows']}>
                {group.rows.map((row) => (
                  <li key={row.row_number} className={styles['row']}>
                    <span className={styles['note']}>Row {row.row_number}</span>
                    <strong>
                      {[row.from_name, row.to_name].filter((name) => name !== null).join(' → ')}
                    </strong>
                    <span className={styles['note']}>{readRowDetails(row)}</span>
                    {row.comment !== null && <span className={styles['note']}>{row.comment}</span>}
                  </li>
                ))}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}
