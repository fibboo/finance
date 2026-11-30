import { useState, type ReactNode } from 'react';

import { toDateText } from '@/lib/format-date';

import { DUPLICATES_ELEMENT_ID, type ImportRow } from '../api/import-decisions';
import styles from './duplicate-rows.module.css';
import controls from './import-controls.module.css';

const VISIBLE_ROWS = 20;

type DuplicateRowsProps = Readonly<{
  rows: readonly ImportRow[];
  isSaving: boolean;
  renderMatch: (row: ImportRow) => ReactNode;
  onDecide: (change: Readonly<{ rows: readonly ImportRow[]; isKept: boolean }>) => void;
}>;

function readRowName(row: Readonly<ImportRow>): string {
  const name = [row.from_name, row.to_name].filter((value) => value !== null).join(' → ');
  return name;
}

export function DuplicateRows({ rows, isSaving, renderMatch, onDecide }: DuplicateRowsProps) {
  const [visible, setVisible] = useState(VISIBLE_ROWS);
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
      <h2 id="duplicate-rows-title" className={controls['cardTitle']}>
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
      <ul className={styles['list']}>
        {rows.slice(0, visible).map((row) => (
          <li className={styles['duplicate']} key={row.row_number}>
            <div className={styles['pair']}>
              <div className={styles['side']}>
                <span className={controls['muted']}>File row {row.row_number}</span>
                <strong>{readRowName(row)}</strong>
                <span className={controls['muted']}>
                  {[
                    row.transaction_date === null ? null : toDateText(row.transaction_date),
                    [row.amount, row.currency].filter((value) => value !== null).join(' '),
                  ]
                    .filter((value) => value !== null && value !== '')
                    .join(' · ')}
                </span>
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
      {visible < rows.length && (
        <div>
          <button
            type="button"
            className={controls['secondaryButton']}
            onClick={() => {
              setVisible(visible + VISIBLE_ROWS);
            }}
          >
            Show more duplicates
          </button>
        </div>
      )}
    </section>
  );
}
