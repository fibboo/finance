import { Skeleton } from '@/components/skeleton/skeleton';

import styles from './account-row.module.css';

export function AccountRowSkeleton() {
  return (
    <li className={styles['account']}>
      <Skeleton className={styles['markSkeleton']} />
      <span className={styles['identity']}>
        <Skeleton className={styles['nameSkeleton']} />
      </span>
      <Skeleton className={styles['balanceSkeleton']} />
    </li>
  );
}
