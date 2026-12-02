import type { ReactNode } from 'react';

import { Skeleton } from '@/components/skeleton/skeleton';
import type { components } from '@/lib/api-schema';

import { readAccountCountText } from './account-count';
import type { AccountGroup as Group } from './account-group-list';
import styles from './account-group.module.css';

type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

type AccountGroupProps = Readonly<{
  group: Group;
  renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
  children: ReactNode;
}>;

export function AccountGroup({ group, renderBalance, children }: AccountGroupProps) {
  return (
    <section aria-label={group.name}>
      <h2 className={styles['heading']}>
        <span className={styles['band']}>
          <span className={styles['title']}>
            {group.name}
            <span aria-hidden="true"> · {group.accounts.length}</span>
            <span className="visually-hidden">, {readAccountCountText(group.accounts.length)}</span>
          </span>
          <span className={styles['amount']}>
            {group.typeBalance !== undefined &&
              (renderBalance === undefined ? (
                <Skeleton className={styles['amountSkeleton']} />
              ) : (
                renderBalance(group.typeBalance)
              ))}
          </span>
        </span>
      </h2>
      {children}
    </section>
  );
}
