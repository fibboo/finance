import type { ReactNode } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

import { readAmountInputProps } from '@/lib/amount-input-props';
import { InputRow } from './input-row';
import styles from './transaction-form.module.css';

type BaseCurrencyAmountRowProps = Readonly<{
  baseCurrency: string;
  baseMinorUnits: number;
  hint: string | undefined;
  registration: UseFormRegisterReturn;
  error: string | undefined;
  action?: ReactNode;
}>;

export function BaseCurrencyAmountRow({
  baseCurrency,
  baseMinorUnits,
  hint,
  registration,
  error,
  action,
}: BaseCurrencyAmountRowProps) {
  return (
    <div className={styles['rows']}>
      <InputRow
        label={`In ${baseCurrency}`}
        input={readAmountInputProps({
          registration,
          isNegativeAllowed: false,
          minorUnits: baseMinorUnits,
        })}
        suffix={
          <>
            {action}
            {baseCurrency}
          </>
        }
        hint={hint}
        error={error}
      />
    </div>
  );
}
