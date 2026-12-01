import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';

import { transactionImportMutations } from '../api/transaction-import-mutations';
import { isImportMatchable } from '../api/transaction-import-queries';
import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';
import styles from './import-summary.module.css';

type ImportSummaryProps = Readonly<{
  transactionImport: components['schemas']['TransactionImport'];
  upload: ReactNode;
  isDiscardDisabled: boolean;
  onDiscard: () => void;
  onMatch: () => void;
}>;

export function ImportSummary({
  transactionImport,
  upload,
  isDiscardDisabled,
  onDiscard,
  onMatch,
}: ImportSummaryProps) {
  const report = useMutation(transactionImportMutations.report());
  const { id, file_name, row_count, file_error_row_count, ignored_columns, already_imported_on } =
    transactionImport;
  const hasErrors = file_error_row_count > 0;
  const hasMatching = isImportMatchable(transactionImport);

  return (
    <section className={controls['card']} aria-labelledby="import-file-title">
      <div className={styles['fileHead']}>
        <span className={styles['fileMark']}>
          <ImportIcon icon="file" />
        </span>
        <div className={styles['fileText']}>
          <h2 id="import-file-title" className={styles['fileName']}>
            {file_name}
          </h2>
          <p className={controls['muted']}>
            {row_count} {row_count === 1 ? 'row' : 'rows'}
            {hasErrors && (
              <>
                {' '}
                · <span className={styles['dangerText']}>{file_error_row_count} with errors</span>
              </>
            )}
          </p>
        </div>
      </div>
      {(ignored_columns.length > 0 || already_imported_on !== null) && (
        <ul className={styles['warnings']}>
          {ignored_columns.length > 0 && (
            <li className={styles['warning']}>
              <ImportIcon icon="warning" />
              <span>
                Ignored columns <strong>{ignored_columns.join(', ')}</strong>
              </span>
            </li>
          )}
          {already_imported_on !== null && (
            <li className={styles['warning']}>
              <ImportIcon icon="warning" />
              <span>This file was already imported on {toDateText(already_imported_on)}.</span>
            </li>
          )}
        </ul>
      )}
      {hasErrors && (
        <p className={controls['text']}>
          Fix file errors and upload the file again. The report lists every error next to its row.
        </p>
      )}
      <div className={controls['buttons']}>
        {hasErrors && (
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={report.isPending}
            onClick={() => {
              report.mutate(id);
            }}
          >
            <ImportIcon icon="download" />
            Error report
          </button>
        )}
        {hasMatching && (
          <button
            type="button"
            className={controls['primaryButton']}
            disabled={isDiscardDisabled}
            onClick={onMatch}
          >
            Continue to matching
          </button>
        )}
      </div>
      <div className={controls['buttons']}>
        {upload}
        <button
          type="button"
          className={controls['dangerButton']}
          disabled={isDiscardDisabled}
          onClick={onDiscard}
        >
          Discard
        </button>
      </div>
    </section>
  );
}
