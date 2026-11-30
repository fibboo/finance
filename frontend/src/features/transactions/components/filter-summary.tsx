import styles from './filter-summary.module.css';
import { TransactionTextParts } from './transaction-text-parts';
import { readSpokenText, type TransactionText } from './transaction-view';

type FilterSummaryProps = Readonly<{
  summary: TransactionText;
  onOpen: () => void;
  onReset: () => void;
}>;

export function FilterSummary({ summary, onOpen, onReset }: FilterSummaryProps) {
  if (summary.length === 0) {
    return null;
  }
  return (
    <div className={styles['summary']}>
      <button
        type="button"
        className={styles['text']}
        aria-label={`Edit filters: ${readSpokenText(summary)}`}
        onClick={onOpen}
      >
        <TransactionTextParts text={summary} />
      </button>
      <button type="button" className={styles['clear']} onClick={onReset}>
        Clear
      </button>
    </div>
  );
}
