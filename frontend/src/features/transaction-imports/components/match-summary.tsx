import type { components } from '@/lib/api-schema';

import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';
import styles from './match-summary.module.css';

type MatchSummaryProps = Readonly<{
  transactionImport: components['schemas']['TransactionImport'];
  isSaving: boolean;
  isPreviewPending: boolean;
  onBack: () => void;
  onPreview: () => void;
  onShowNames: (() => void) | undefined;
  onShowDuplicates: (() => void) | undefined;
  onShowErrorRows: () => void;
}>;

export function MatchSummary({
  transactionImport,
  isSaving,
  isPreviewPending,
  onBack,
  onPreview,
  onShowNames,
  onShowDuplicates,
  onShowErrorRows,
}: MatchSummaryProps) {
  const unresolved = transactionImport.entities.filter(({ issue }) => issue !== null).length;
  const matched = transactionImport.entities.length - unresolved;
  const duplicates = transactionImport.undecided_duplicate_count;
  const errorRows = transactionImport.error_row_count;
  return (
    <section className={controls['card']} aria-labelledby="import-match-title">
      <h2 id="import-match-title" className={controls['cardTitle']}>
        Match the names
      </h2>
      <p className={controls['text']}>
        Tell the import which account, category, income source and location each name in{' '}
        {transactionImport.file_name} means.
      </p>
      <ul className={styles['counts']}>
        <li data-unresolved={unresolved > 0}>
          <ImportIcon icon={unresolved > 0 ? 'warning' : 'check'} />
          {unresolved > 0 && onShowNames !== undefined ? (
            <button type="button" className={styles['link']} onClick={onShowNames}>
              {unresolved} {unresolved === 1 ? 'name' : 'names'} to decide
            </button>
          ) : (
            `${String(unresolved)} ${unresolved === 1 ? 'name' : 'names'} to decide`
          )}
        </li>
        <li data-unresolved={duplicates > 0}>
          <ImportIcon icon={duplicates > 0 ? 'warning' : 'check'} />
          {duplicates > 0 && onShowDuplicates !== undefined ? (
            <button type="button" className={styles['link']} onClick={onShowDuplicates}>
              {duplicates} {duplicates === 1 ? 'duplicate' : 'duplicates'} to decide
            </button>
          ) : (
            `${String(duplicates)} ${duplicates === 1 ? 'duplicate' : 'duplicates'} to decide`
          )}
        </li>
        {errorRows > 0 && (
          <li data-unresolved>
            <ImportIcon icon="warning" />
            <button
              type="button"
              className={styles['link']}
              disabled={isSaving || isPreviewPending}
              onClick={onShowErrorRows}
            >
              {errorRows} {errorRows === 1 ? 'row' : 'rows'} with errors, such as a transfer whose
              two sides got the same account
            </button>
          </li>
        )}
        <li>
          <ImportIcon icon="check" />
          {matched} {matched === 1 ? 'name' : 'names'} matched
        </li>
      </ul>
      <div className={controls['buttons']}>
        <button
          type="button"
          className={controls['primaryButton']}
          disabled={!transactionImport.is_ready_for_preview || isSaving || isPreviewPending}
          onClick={onPreview}
        >
          Preview
        </button>
        <button
          type="button"
          className={controls['secondaryButton']}
          disabled={isSaving || isPreviewPending}
          onClick={onBack}
        >
          Back to the file
        </button>
      </div>
      <p className={controls['muted']} role="status">
        {isPreviewPending
          ? 'Starting the preview…'
          : isSaving
            ? 'Saving decisions…'
            : 'Decisions are saved as you make them.'}
      </p>
    </section>
  );
}
