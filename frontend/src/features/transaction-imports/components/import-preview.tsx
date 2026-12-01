import type { components } from '@/lib/api-schema';
import { LOCALE } from '@/lib/format-money';

import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';
import styles from './import-preview.module.css';

type ImportPreviewProps = Readonly<{
  preview: components['schemas']['ImportPreview'];
  isConfirmDisabled: boolean;
  isBackDisabled: boolean;
  onConfirm: () => void;
  onBack: () => void;
  onShowErrorRows: () => void;
}>;

const TIME_FORMAT = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });

export function ImportPreview({
  preview,
  isConfirmDisabled,
  isBackDisabled,
  onConfirm,
  onBack,
  onShowErrorRows,
}: ImportPreviewProps) {
  const hasErrors = preview.error_row_count > 0 || preview.import_errors.length > 0;
  const isEmpty = preview.added_count === 0;
  return (
    <section className={controls['card']} aria-labelledby="import-preview-title">
      <h2 id="import-preview-title" className={controls['cardTitle']}>
        Preview
      </h2>
      <dl className={styles['facts']}>
        <div>
          <dt>Transactions to add</dt>
          <dd>{preview.added_count}</dd>
        </div>
        <div>
          <dt>Duplicates skipped</dt>
          <dd>{preview.skipped_count}</dd>
        </div>
        <div>
          <dt>To create</dt>
          <dd>{preview.created_entity_count}</dd>
        </div>
        {preview.error_row_count > 0 && (
          <div className={styles['danger']}>
            <dt>Rows with errors</dt>
            <dd>
              <button type="button" className={styles['link']} onClick={onShowErrorRows}>
                {preview.error_row_count} {preview.error_row_count === 1 ? 'row' : 'rows'}
              </button>
            </dd>
          </div>
        )}
      </dl>
      {hasErrors || isEmpty ? (
        <p className={styles['blocked']}>
          <ImportIcon icon="warning" />
          {hasErrors
            ? 'Fix the errors to confirm the import.'
            : 'The import adds no transactions: every row is skipped.'}
        </p>
      ) : (
        <p className={controls['text']}>
          Check the balances. Nothing is written until you confirm.
        </p>
      )}
      <div className={controls['buttons']}>
        <button
          type="button"
          className={controls['primaryButton']}
          disabled={hasErrors || isEmpty || isConfirmDisabled}
          onClick={onConfirm}
        >
          Confirm import
        </button>
        <button
          type="button"
          className={controls['secondaryButton']}
          disabled={isBackDisabled}
          onClick={onBack}
        >
          Back to matching
        </button>
      </div>
      <p className={controls['muted']}>
        Previewed {TIME_FORMAT.format(new Date(preview.computed_at))}.
      </p>
    </section>
  );
}
