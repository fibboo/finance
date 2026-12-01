import controls from './import-controls.module.css';

type PreviewStartProps = Readonly<{
  isReady: boolean;
  isPending: boolean;
  onPreview: () => void;
  onBack: () => void;
}>;

export function PreviewStart({ isReady, isPending, onPreview, onBack }: PreviewStartProps) {
  return (
    <section className={controls['card']} aria-labelledby="preview-start-title">
      <h2 id="preview-start-title" className={controls['cardTitle']}>
        Preview
      </h2>
      <p className={controls['text']}>
        The preview runs every row through your ledger and shows the balances the import leaves.
        Nothing is written until you confirm.
      </p>
      <div className={controls['buttons']}>
        <button
          type="button"
          className={controls['primaryButton']}
          disabled={!isReady || isPending}
          onClick={onPreview}
        >
          Preview
        </button>
        <button
          type="button"
          className={controls['secondaryButton']}
          disabled={isPending}
          onClick={onBack}
        >
          Back to matching
        </button>
      </div>
      {isPending && (
        <p className={controls['muted']} role="status">
          Starting the preview…
        </p>
      )}
    </section>
  );
}
