import { type ReactNode, useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

import type { components } from '@/lib/api-schema';

import { readAmountInputProps } from '@/lib/amount-input-props';
import styles from './foreign-amount-row.module.css';
import { InputRow } from './input-row';

type DictionaryItem = components['schemas']['DictionaryItem'];

type ForeignAmountRowProps = Readonly<{
  label: string;
  hint: string | undefined;
  currencyLabel: string;
  amountRegistration: UseFormRegisterReturn;
  amountMinorUnits: number;
  currencyRegistration: UseFormRegisterReturn;
  currencies: readonly DictionaryItem[];
  amountError: string | undefined;
  currencyError: string | undefined;
  action?: ReactNode;
}>;

export function ForeignAmountRow({
  label,
  hint,
  currencyLabel,
  amountRegistration,
  amountMinorUnits,
  currencyRegistration,
  currencies,
  amountError,
  currencyError,
  action,
}: ForeignAmountRowProps) {
  const currencyErrorId = useId();
  return (
    <div>
      <InputRow
        label={label}
        input={readAmountInputProps({
          registration: amountRegistration,
          isNegativeAllowed: false,
          minorUnits: amountMinorUnits,
        })}
        suffix={
          <>
            {action}
            <select
              {...currencyRegistration}
              className={styles['currencySelect']}
              aria-label={currencyLabel}
              aria-invalid={currencyError !== undefined}
              aria-describedby={currencyError === undefined ? undefined : currencyErrorId}
            >
              <option value="">Currency</option>
              {currencies.map((currency) => (
                <option key={currency.key} value={currency.key}>
                  {currency.key}
                </option>
              ))}
            </select>
          </>
        }
        hint={hint}
        error={amountError}
      />
      {currencyError !== undefined && (
        <span id={currencyErrorId} className={styles['fieldError']}>
          {currencyError}
        </span>
      )}
    </div>
  );
}
