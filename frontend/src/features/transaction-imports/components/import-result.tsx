import { Link } from 'react-router';

import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';

import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';
import styles from './import-result.module.css';

type ImportResultProps = Readonly<{
  result: components['schemas']['ImportResult'] | null;
  transactionsHref: string;
  onImportAnother: () => void;
}>;

export function ImportResult({ result, transactionsHref, onImportAnother }: ImportResultProps) {
  return (
    <section className={controls['card']} aria-labelledby="import-result-title">
      <span className={styles['mark']}>
        <ImportIcon icon="check" />
      </span>
      <h2 id="import-result-title" className={controls['cardTitle']}>
        Import finished
      </h2>
      {result !== null && (
        <dl className={styles['facts']}>
          <div>
            <dt>Transactions added</dt>
            <dd>{result.transaction_count}</dd>
          </div>
          <div>
            <dt>Created</dt>
            <dd>
              {result.created_entity_count}{' '}
              {result.created_entity_count === 1
                ? 'account, category or location'
                : 'accounts, categories and locations'}
            </dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>
              {toDateText(result.date_from)} – {toDateText(result.date_to)}
            </dd>
          </div>
        </dl>
      )}
      <div className={controls['buttons']}>
        <Link
          to={transactionsHref}
          className={`${controls['primaryButton'] ?? ''} ${styles['link'] ?? ''}`}
        >
          Show the transactions
        </Link>
        <button type="button" className={controls['secondaryButton']} onClick={onImportAnother}>
          Import another file
        </button>
      </div>
    </section>
  );
}
