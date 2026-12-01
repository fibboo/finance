import controls from './import-controls.module.css';

type ImportRunSummaryProps = Readonly<{ isApplying: boolean; fileName: string; rowCount: number }>;

export function ImportRunSummary({ isApplying, fileName, rowCount }: ImportRunSummaryProps) {
  return (
    <section className={controls['card']} aria-labelledby="import-run-title">
      <h2 id="import-run-title" className={controls['cardTitle']}>
        {isApplying ? 'Import' : 'Preview'}
      </h2>
      <p className={controls['text']}>
        {fileName} · {rowCount} {rowCount === 1 ? 'row' : 'rows'}
      </p>
      <div className={controls['buttons']}>
        <button type="button" className={controls['secondaryButton']} disabled>
          Back to matching
        </button>
      </div>
    </section>
  );
}
