import controls from './import-controls.module.css';
import styles from './import-progress.module.css';

type ImportProgressProps = Readonly<{ isApplying: boolean; rowCount: number }>;

export function ImportProgress({ isApplying, rowCount }: ImportProgressProps) {
  return (
    <section className={styles['progress']} role="status" aria-live="polite">
      <span className={styles['spinner']} aria-hidden="true" />
      <h2 className={controls['cardTitle']}>
        {isApplying ? 'Importing the transactions' : 'Preparing the preview'}
      </h2>
      <p className={controls['text']}>
        {isApplying
          ? 'The balances you confirmed are being written. You can leave this page; the import keeps running and shows its result here.'
          : `The import runs ${String(rowCount)} rows through your ledger to show the balances it will leave. You can leave this page and come back.`}
      </p>
      <p className={controls['muted']}>
        New transactions and account changes wait until it finishes.
      </p>
    </section>
  );
}
