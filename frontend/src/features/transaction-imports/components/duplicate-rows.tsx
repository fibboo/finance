import { useEffect, useState, type ReactNode } from 'react';

import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';

import { DUPLICATES_ELEMENT_ID, type ImportRow } from '../api/import-decisions';
import styles from './duplicate-rows.module.css';
import controls from './import-controls.module.css';

const VISIBLE_ROWS = 20;

type DictionaryItem = components['schemas']['DictionaryItem'];

type DuplicateRowsProps = Readonly<{
  rows: readonly ImportRow[];
  transactionTypes: readonly DictionaryItem[];
  isSaving: boolean;
  renderMatch: (row: ImportRow) => ReactNode;
  onDecide: (change: Readonly<{ rows: readonly ImportRow[]; isKept: boolean }>) => void;
}>;

function readRowName(row: Readonly<ImportRow>): string {
  const name = [row.from_name, row.to_name].filter((value) => value !== null).join(' → ');
  return name;
}

function readRowAmounts(row: Readonly<ImportRow>): string {
  const amount = [row.amount, row.currency].filter((value) => value !== null).join(' ');
  const isConverted =
    row.to_amount !== null && (row.to_amount !== row.amount || row.to_currency !== row.currency);
  const amounts = isConverted
    ? `${amount} → ${[row.to_amount, row.to_currency].filter((value) => value !== null).join(' ')}`
    : amount;
  return amounts;
}

export function DuplicateRows({
  rows,
  transactionTypes,
  isSaving,
  renderMatch,
  onDecide,
}: DuplicateRowsProps) {
  const [visible, setVisible] = useState(VISIBLE_ROWS);
  const [edge, setEdge] = useState<HTMLDivElement | null>(null);
  const hasMoreRows = visible < rows.length;
  useEffect(() => {
    if (edge === null || !hasMoreRows) {
      return undefined;
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible((shown) => shown + VISIBLE_ROWS);
      }
    });
    observer.observe(edge);
    return () => {
      observer.disconnect();
    };
  }, [edge, hasMoreRows, visible]);
  const hasRowsToKeep = rows.some(({ is_kept }) => is_kept !== true);
  const hasRowsToSkip = rows.some(({ is_kept }) => is_kept !== false);
  if (rows.length === 0) {
    return null;
  }

  return (
    <section
      id={DUPLICATES_ELEMENT_ID}
      className={`${controls['card'] ?? ''} ${styles['card'] ?? ''}`}
      aria-labelledby="duplicate-rows-title"
    >
      <div className={`${styles['head'] ?? ''} ${controls['stickyHead'] ?? ''}`}>
        <h2 id="duplicate-rows-title" className={controls['cardTitle']} tabIndex={-1}>
          Possible duplicates <span className={styles['count']}>{rows.length}</span>
        </h2>
        <div className={controls['buttons']}>
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={isSaving || !hasRowsToKeep}
            onClick={() => {
              onDecide({ rows, isKept: true });
            }}
          >
            Keep all
          </button>
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={isSaving || !hasRowsToSkip}
            onClick={() => {
              onDecide({ rows, isKept: false });
            }}
          >
            Skip all
          </button>
        </div>
      </div>
      <ul className={styles['list']}>
        {rows.slice(0, visible).map((row) => (
          <li className={styles['duplicate']} key={row.row_number}>
            <div className={styles['pair']}>
              <div className={styles['side']}>
                <span className={controls['muted']}>
                  {[
                    `File row ${String(row.row_number)}`,
                    transactionTypes.find(({ key }) => key === row.transaction_type)?.label,
                  ]
                    .filter((value) => value !== undefined)
                    .join(' · ')}
                </span>
                <strong>{readRowName(row)}</strong>
                <span className={controls['muted']}>
                  {[
                    row.transaction_date === null ? null : toDateText(row.transaction_date),
                    readRowAmounts(row),
                  ]
                    .filter((value) => value !== null && value !== '')
                    .join(' · ')}
                </span>
                {row.location_name !== null && (
                  <span className={controls['muted']}>{row.location_name}</span>
                )}
                {row.comment !== null && <span className={controls['muted']}>{row.comment}</span>}
              </div>
              <div className={styles['side']}>{renderMatch(row)}</div>
            </div>
            <div className={controls['buttons']}>
              <button
                type="button"
                className={controls['secondaryButton']}
                aria-label={`Keep row ${String(row.row_number)}`}
                aria-pressed={row.is_kept === true}
                disabled={isSaving}
                onClick={() => {
                  onDecide({ rows: [row], isKept: true });
                }}
              >
                Keep
              </button>
              <button
                type="button"
                className={controls['secondaryButton']}
                aria-label={`Skip row ${String(row.row_number)}`}
                aria-pressed={row.is_kept === false}
                disabled={isSaving}
                onClick={() => {
                  onDecide({ rows: [row], isKept: false });
                }}
              >
                Skip
              </button>
            </div>
          </li>
        ))}
      </ul>
      {hasMoreRows && (
        <div ref={setEdge} role="status">
          Loading more duplicates…
        </div>
      )}
    </section>
  );
}
