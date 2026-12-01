import { useId } from 'react';

import { ApiError } from '@/lib/api-error';

import styles from './file-upload.module.css';
import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';

type FileUploadProps = Readonly<{
  isReplacement: boolean;
  isDisabled: boolean;
  isPending: boolean;
  fileName: string | undefined;
  error: Error | null;
  onUpload: (file: File) => void;
}>;

function readUploadError(error: Error): string {
  if (error instanceof ApiError) {
    if (error.status === 413) {
      return 'The file is too large.';
    }
    if (error.status === 422 && error.error_code === 'IMPORT_FILE_INVALID') {
      return error.message;
    }
    if (error.status === 409 && error.error_code === 'IMPORT_IN_PROGRESS') {
      return 'An import is already running. Try again when it finishes.';
    }
  }
  return 'The file could not be uploaded. Try again.';
}

export function FileUpload({
  isReplacement,
  isDisabled,
  isPending,
  fileName,
  error,
  onUpload,
}: FileUploadProps) {
  const labelId = useId();
  const hintId = useId();
  const errorId = useId();
  const picker = (
    <label className={isReplacement ? controls['secondaryButton'] : styles['dropZone']}>
      <ImportIcon icon="upload" />
      <span id={labelId} className={isReplacement ? undefined : styles['dropTitle']}>
        {isPending
          ? 'Uploading…'
          : isReplacement
            ? 'Upload another file'
            : 'Choose an XLSX or CSV file'}
      </span>
      <input
        className={isReplacement ? 'visually-hidden' : styles['dropInput']}
        type="file"
        accept=".xlsx,.csv"
        aria-labelledby={labelId}
        disabled={isDisabled}
        aria-describedby={error !== null ? errorId : isReplacement ? undefined : hintId}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file !== undefined) {
            onUpload(file);
          }
        }}
      />
      {!isReplacement && (
        <span id={hintId} className={controls['muted']}>
          or drop it here
        </span>
      )}
    </label>
  );

  const feedback =
    error === null ? null : (
      <p id={errorId} className={styles['fileError']} role="alert">
        <ImportIcon icon="warning" />
        <span>
          {fileName !== undefined && (
            <>
              <strong>{fileName}</strong>
              <br />
            </>
          )}
          {readUploadError(error)}
        </span>
      </p>
    );

  if (isReplacement) {
    return (
      <div className={styles['replacement']}>
        {picker}
        {feedback}
      </div>
    );
  }

  return (
    <section
      className={`${controls['card'] ?? ''} ${styles['uploadCard'] ?? ''}`}
      aria-labelledby="import-upload-title"
    >
      <h2 id="import-upload-title" className={controls['cardTitle']}>
        Upload the file
      </h2>
      {picker}
      {feedback}
    </section>
  );
}
