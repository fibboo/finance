import type { ReactNode } from 'react';

import { Skeleton } from '@/components/skeleton/skeleton';
import type { components } from '@/lib/api-schema';

import { readAccountCountText } from './account-count';
import type { AccountGroup as Group } from './account-group-list';
import styles from './account-group.module.css';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

type AccountGroupProps = Readonly<{
  group: Group;
  renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
  renderAccount: (account: Account) => ReactNode;
}>;

export function AccountGroup({ group, renderBalance, renderAccount }: AccountGroupProps) {
  return (
    <section className={styles['group']} aria-label={group.name}>
      <h2 className={styles['heading']}>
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
      </h2>
      <ul className={styles['accounts']}>{group.accounts.map(renderAccount)}</ul>
    </section>
  );
}
