import type { components } from '@/lib/api-schema';

import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';
import styles from './import-problems.module.css';

type ImportProblem = components['schemas']['ImportProblem'];

type ImportProblemsProps = Readonly<{
  problems: readonly ImportProblem[];
  restoringAccountId: string | undefined;
  restoreError: string | undefined;
  onRestore: (accountId: string) => void;
}>;

export function ImportProblems({
  problems,
  restoringAccountId,
  restoreError,
  onRestore,
}: ImportProblemsProps) {
  return (
    <section className={styles['problems']} aria-labelledby="import-problems-title">
      <h2 id="import-problems-title" className={styles['title']}>
        <ImportIcon icon="warning" />
        The import can’t be applied yet
      </h2>
      <ul className={styles['list']}>
        {problems.map((problem) => (
          <li
            key={`${problem.code}:${problem.account_id ?? problem.message}`}
            className={styles['item']}
          >
            <span>{problem.message}</span>
            {problem.account_id !== null && (
              <button
                type="button"
                className={controls['secondaryButton']}
                disabled={restoringAccountId !== undefined}
                onClick={() => {
                  if (problem.account_id !== null) {
                    onRestore(problem.account_id);
                  }
                }}
              >
                <ImportIcon icon="restore" />
                {restoringAccountId === problem.account_id ? 'Restoring…' : 'Restore the account'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {restoreError !== undefined && (
        <p className={styles['restoreError']} role="alert">
          The account was not restored: {restoreError} Restore it from Accounts, where it can take
          another name.
        </p>
      )}
    </section>
  );
}
