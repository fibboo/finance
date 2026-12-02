import { type ReactNode, useId } from 'react';

import { Skeleton } from '@/components/skeleton/skeleton';
import type { components } from '@/lib/api-schema';

import { readAccountCountText } from './account-count';
import type { AccountGroup as Group } from './account-group-list';
import styles from './account-group.module.css';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

const CHEVRON_ICON_PATH = 'm6 9 6 6 6-6';

type AccountGroupProps = Readonly<{
  group: Group;
  renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
  renderAccount: (account: Account) => ReactNode;
  onToggle: (group: Group) => void;
}>;

export function AccountGroup({ group, renderBalance, renderAccount, onToggle }: AccountGroupProps) {
  const accountsId = useId();
  return (
    <section
      className={
        group.isOpen ? styles['group'] : `${styles['group'] ?? ''} ${styles['closed'] ?? ''}`
      }
      aria-label={group.name}
    >
      <h2 className={styles['heading']}>
        <button
          type="button"
          className={styles['toggle']}
          aria-expanded={group.isOpen}
          aria-controls={group.isOpen ? accountsId : undefined}
          onClick={() => {
            onToggle(group);
          }}
        >
          <span className={styles['title']}>
            <span className={styles['name']}>{group.name}</span>
            <span className={styles['count']}>{readAccountCountText(group.accounts.length)}</span>
          </span>
          <span className={styles['amount']}>
            {group.typeBalance !== undefined &&
              (renderBalance === undefined ? (
                <Skeleton className={styles['amountSkeleton']} />
              ) : (
                renderBalance(group.typeBalance)
              ))}
          </span>
          <svg className={styles['chevron']} aria-hidden="true" viewBox="0 0 24 24">
            <path d={CHEVRON_ICON_PATH} />
          </svg>
        </button>
      </h2>
      {group.isOpen && (
        <ul id={accountsId} className={styles['accounts']}>
          {group.accounts.map(renderAccount)}
        </ul>
      )}
    </section>
  );
}
