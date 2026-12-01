import { ImportIcon } from './import-icon';
import styles from './import-failure.module.css';

type ImportFailureProps = Readonly<{ failure: string }>;

export function ImportFailure({ failure }: ImportFailureProps) {
  return (
    <p className={styles['failure']} role="alert">
      <ImportIcon icon="warning" />
      <span>{failure}</span>
    </p>
  );
}
