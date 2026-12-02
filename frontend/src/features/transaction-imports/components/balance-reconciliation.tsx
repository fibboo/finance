import { useId, useState } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { readAmountInputProps } from '@/lib/amount-input-props';
import { formatMoney } from '@/lib/format-money';

import {
  type BalanceAccount,
  type BalanceDecisionsInput,
  isBaseAmountNeeded,
  readAdjustment,
} from '../schemas/balance-decisions';
import styles from './balance-reconciliation.module.css';
import controls from './import-controls.module.css';

type BalanceReconciliationProps = Readonly<{
  account: BalanceAccount;
  baseCurrency: string;
  baseMinorUnits: number;
}>;

function readAdjustmentText({
  adjustment,
  account,
}: Readonly<{ adjustment: number | undefined; account: BalanceAccount }>): string {
  const adjustmentText =
    adjustment === undefined || adjustment === 0
      ? 'No adjustment'
      : `Adjustment ${formatMoney({
          amount: adjustment,
          currency: account.balance.currency,
          minorUnits: account.minorUnits,
          signDisplay: 'exceptZero',
        })}`;
  return adjustmentText;
}

export function BalanceReconciliation({
  account,
  baseCurrency,
  baseMinorUnits,
}: BalanceReconciliationProps) {
  const editorId = useId();
  const realBalanceId = useId();
  const baseAmountId = useId();
  const adjustmentId = useId();
  const { register, control, formState } = useFormContext<BalanceDecisionsInput>();
  const realBalanceText = useWatch({
    control,
    name: `balances.${account.balance.account_key}.real_balance`,
    defaultValue: '',
  });
  const [isOpen, setIsOpen] = useState(account.balance.real_balance !== null);
  const adjustment = readAdjustment({ realBalanceText, account });
  const isBaseNeeded = isBaseAmountNeeded({ realBalanceText, account });
  const errors = formState.errors.balances?.[account.balance.account_key];
  const realBalanceError = errors?.real_balance?.message;
  const baseAmountError = errors?.base_currency_amount?.message;
  const { name, currency } = account.balance;
  const isExpanded = isOpen || errors !== undefined;
  return (
    <div className={styles['reconciliation']}>
      <button
        type="button"
        className={controls['secondaryButton']}
        aria-expanded={isExpanded}
        aria-controls={editorId}
        onClick={() => {
          setIsOpen(!isExpanded);
        }}
      >
        Reconcile {name}
      </button>
      <div id={editorId} className={styles['editor']} hidden={!isExpanded}>
        <p className={styles['adjustment']}>
          After the imported rows{' '}
          {formatMoney({
            amount: Number(account.balance.balance_after_import),
            currency,
            minorUnits: account.minorUnits,
          })}
        </p>
        <label htmlFor={realBalanceId} className={styles['label']}>
          Real balance · {currency}
        </label>
        <input
          {...readAmountInputProps({
            registration: register(`balances.${account.balance.account_key}.real_balance`),
            isNegativeAllowed: true,
            minorUnits: account.minorUnits,
          })}
          id={realBalanceId}
          className={styles['input']}
          placeholder="Optional"
          aria-invalid={realBalanceError !== undefined}
          aria-describedby={adjustmentId}
        />
        <p id={adjustmentId} className={styles['adjustment']}>
          {realBalanceError === undefined ? (
            readAdjustmentText({ adjustment, account })
          ) : (
            <span className={styles['error']}>{realBalanceError}</span>
          )}
        </p>
        {isBaseNeeded && (
          <>
            <label htmlFor={baseAmountId} className={styles['label']}>
              Adjustment value · {baseCurrency}
            </label>
            <input
              {...readAmountInputProps({
                registration: register(
                  `balances.${account.balance.account_key}.base_currency_amount`,
                ),
                isNegativeAllowed: false,
                minorUnits: baseMinorUnits,
              })}
              id={baseAmountId}
              className={styles['input']}
              aria-invalid={baseAmountError !== undefined}
              aria-describedby={`${baseAmountId}-hint`}
            />
            <p id={`${baseAmountId}-hint`} className={styles['adjustment']}>
              {baseAmountError === undefined ? (
                `${name} has no rate on this date. Enter what this adjustment is worth in ${baseCurrency}, not the whole balance.`
              ) : (
                <span className={styles['error']}>{baseAmountError}</span>
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
