import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';

import { LoadError } from '@/components/load-error/load-error';
import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';

import { readImportRowParams, writeImportRowParams } from '../api/import-row-params';
import { transactionImportQueries } from '../api/transaction-import-queries';
import controls from './import-controls.module.css';
import styles from './import-rows.module.css';

type Dictionary = readonly components['schemas']['DictionaryItem'][];
type ImportRowsProps = Readonly<{
  transactionImport: components['schemas']['TransactionImport'];
  columns: Dictionary;
  transactionTypes: Dictionary;
}>;

export function ImportRows({ transactionImport, columns, transactionTypes }: ImportRowsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { page, hasErrors } = readImportRowParams({ searchParams, importId: transactionImport.id });
  const isErrorsOnly = hasErrors ?? transactionImport.file_error_row_count > 0;
  const rows = useQuery(
    transactionImportQueries.rows({
      importId: transactionImport.id,
      page,
      hasErrors: isErrorsOnly,
    }),
  );
  const rowCount = isErrorsOnly ? transactionImport.error_row_count : transactionImport.row_count;

  function showRows({
    page,
    hasErrors,
  }: Readonly<{ page: number; hasErrors: boolean | undefined }>) {
    setSearchParams(
      writeImportRowParams({ searchParams, importId: transactionImport.id, page, hasErrors }),
      { preventScrollReset: true },
    );
  }

  return (
    <section
      className={`${controls['card'] ?? ''} ${styles['rowsCard'] ?? ''}`}
      aria-labelledby="import-rows-title"
    >
      <div className={`${styles['rowsHead'] ?? ''} ${controls['stickyHead'] ?? ''}`}>
        <h2 id="import-rows-title" className={controls['cardTitle']}>
          Rows <span className={styles['count']}>{rows.data?.total ?? rowCount}</span>
        </h2>
        <label className={styles['toggle']}>
          <input
            type="checkbox"
            checked={isErrorsOnly}
            onChange={(event) => {
              showRows({ page: 1, hasErrors: event.currentTarget.checked });
            }}
          />
          Only rows with errors
        </label>
      </div>
      {rows.isPending && (
        <p className={styles['empty']} role="status">
          Loading rows…
        </p>
      )}
      {rows.isError && rows.data === undefined && (
        <LoadError
          message="The rows could not be loaded."
          onRetry={() => {
            void rows.refetch();
          }}
        />
      )}
      {rows.data !== undefined && (
        <>
          {rows.data.items.length === 0 && (
            <p className={styles['empty']}>
              {isErrorsOnly ? 'No rows with errors.' : 'No rows on this page.'}
            </p>
          )}
          <ol className={styles['rows']} aria-label="File rows">
            {rows.data.items.map((row) => {
              const endpoints = [row.from_name, row.to_name]
                .filter((name) => name !== null)
                .join(' → ');
              const transactionType = transactionTypes.find(
                ({ key }) => key === row.transaction_type,
              )?.label;
              const details = [
                transactionType,
                row.transaction_date === null ? null : toDateText(row.transaction_date),
                row.comment,
              ]
                .filter((detail) => detail !== undefined && detail !== null && detail !== '')
                .join(' · ');
              const amount = [row.amount, row.currency].filter((value) => value !== null).join(' ');

              return (
                <li
                  key={row.row_number}
                  className={row.errors.length > 0 ? styles['errorRow'] : styles['row']}
                >
                  <span className={styles['rowNumber']}>
                    <span className="visually-hidden">Row </span>
                    {row.row_number}
                  </span>
                  <div className={styles['rowBody']}>
                    <div className={styles['rowLine']}>
                      {endpoints !== '' && <span className={styles['rowTitle']}>{endpoints}</span>}
                      {amount !== '' && <span className={styles['rowAmount']}>{amount}</span>}
                    </div>
                    {details !== '' && <p className={styles['rowDetails']}>{details}</p>}
                    {row.errors.length > 0 && (
                      <ul className={styles['rowErrors']}>
                        {row.errors.map((error) => (
                          <li
                            key={`${error.column ?? ''}:${error.code}:${error.message}`}
                            className={styles['rowError']}
                          >
                            {error.column !== null && (
                              <span className={styles['column']}>
                                {columns.find(({ key }) => key === error.column)?.label ??
                                  error.column}
                              </span>
                            )}
                            <span>
                              {error.message}
                              {error.correction !== null && (
                                <span className={styles['correction']}> · {error.correction}</span>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
      {(page > 1 || (rows.data?.pages ?? 0) > 1) && (
        <nav className={styles['pagination']} aria-label="Import row pages">
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={page === 1}
            onClick={() => {
              showRows({ page: page - 1, hasErrors: isErrorsOnly });
            }}
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {page}
            {rows.data !== undefined && rows.data.pages >= page && ` of ${String(rows.data.pages)}`}
          </span>
          <button
            type="button"
            className={controls['secondaryButton']}
            disabled={rows.data === undefined || page >= rows.data.pages}
            onClick={() => {
              showRows({ page: page + 1, hasErrors: isErrorsOnly });
            }}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
