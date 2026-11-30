import type { Ref } from 'react';

import styles from './deleted-filter-switch.module.css';

type DeletedFilterSwitchProps = Readonly<{
  isShown: boolean;
  isInPanel?: boolean;
  inputRef?: Ref<HTMLInputElement> | undefined;
  onChange: (isShown: boolean) => void;
}>;

export function DeletedFilterSwitch({
  isShown,
  isInPanel = false,
  inputRef,
  onChange,
}: DeletedFilterSwitchProps) {
  const className = isInPanel
    ? `${styles['toggle'] ?? ''} ${styles['inPanel'] ?? ''}`
    : styles['toggle'];
  return (
    <label className={className}>
      <input
        ref={inputRef}
        type="checkbox"
        role="switch"
        className={styles['switch']}
        checked={isShown}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      Deleted
    </label>
  );
}
