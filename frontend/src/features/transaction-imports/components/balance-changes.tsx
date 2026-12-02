import type { SubmitEventHandler } from 'react';

import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import type { BalanceAccount } from '../schemas/balance-decisions';
import styles from './balance-changes.module.css';
import { BalanceReconciliation } from './balance-reconciliation';
import controls from './import-controls.module.css';

type ImportBalanceChange = components['schemas']['ImportBalanceChange'];

type BalanceChangesProps = Readonly<{
  balances: readonly ImportBalanceChange[];
  accounts: readonly BalanceAccount[];
  adjustmentDate: string | null;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
  isChanged: boolean;
  isSaving: boolean;
  saveError: string | undefined;
  onSave: SubmitEventHandler<HTMLFormElement>;
}>;

function readBaseAfter({
  balance,
  baseCurrency,
  baseMinorUnits,
}: Readonly<{
  balance: ImportBalanceChange;
  baseCurrency: string;
  baseMinorUnits: number;
}>): string {
  const estimate = balance.estimated_base_balance_after;
  const baseAfter =
    estimate === null
      ? formatMoney({
          amount: Number(balance.base_currency_balance_after),
          currency: baseCurrency,
          minorUnits: baseMinorUnits,
        })
      : `≈ ${formatMoney({ amount: Number(estimate), currency: baseCurrency, minorUnits: baseMinorUnits })} estimate`;
  return baseAfter;
}

export function BalanceChanges({
  balances,
  accounts,
  adjustmentDate,
  baseCurrency,
  currencyMinorUnits,
  isChanged,
  isSaving,
  saveError,
  onSave,
}: BalanceChangesProps) {
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  return (
    <section className={controls['card']} aria-labelledby="balance-changes-title">
      <h2
        id="balance-changes-title"
        className={`${styles['title'] ?? ''} ${controls['stickyHead'] ?? ''}`}
      >
        Balances after the import
      </h2>
      {accounts.length > 0 && (
        <p className={controls['text']}>
          Optionally enter a real balance in the account currency. Leave it blank to keep the
          imported balance.
          {adjustmentDate !== null && ` Adjustments are dated ${toDateText(adjustmentDate)}.`}
        </p>
      )}
      <div className={styles['scroll']}>
        <table className={styles['table']}>
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col" className={styles['number']}>
                Before
              </th>
              <th scope="col" className={styles['number']}>
                Change
              </th>
              <th scope="col" className={styles['number']}>
                After
              </th>
            </tr>
          </thead>
          <tbody>
            {balances.map((balance) => {
              const isForeign = balance.currency !== baseCurrency;
              const minorUnits = readMinorUnits({ currencyMinorUnits, currency: balance.currency });
              return (
                <tr key={balance.account_key}>
                  <th scope="row">
                    <span className={styles['name']}>
                      {balance.name}
                      {balance.is_new && <span className={styles['newBadge']}>New</span>}
                    </span>
                    <span className={styles['note']}>{balance.currency}</span>
                  </th>
                  <td className={styles['number']}>
                    {formatMoney({
                      amount: Number(balance.balance_before),
                      currency: balance.currency,
                      minorUnits,
                    })}
                    {isForeign && (
                      <span className={styles['note']}>
                        {formatMoney({
                          amount: Number(balance.base_currency_balance_before),
                          currency: baseCurrency,
                          minorUnits: baseMinorUnits,
                        })}
                      </span>
                    )}
                  </td>
                  <td className={`${styles['number'] ?? ''} ${styles['change'] ?? ''}`}>
                    {formatMoney({
                      amount: Number(balance.balance_after_import) - Number(balance.balance_before),
                      currency: balance.currency,
                      minorUnits,
                      signDisplay: 'exceptZero',
                    })}
                  </td>
                  <td className={styles['number']}>
                    <strong>
                      {formatMoney({
                        amount: Number(balance.balance_after_import),
                        currency: balance.currency,
                        minorUnits,
                      })}
                    </strong>
                    {(isForeign || balance.estimated_base_balance_after !== null) && (
                      <span className={styles['note']}>
                        {readBaseAfter({ balance, baseCurrency, baseMinorUnits })}
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {accounts.length > 0 && (
        <form className={styles['form']} noValidate onSubmit={onSave}>
          {accounts.map((account) => (
            <BalanceReconciliation
              key={account.balance.account_key}
              account={account}
              baseCurrency={baseCurrency}
              baseMinorUnits={baseMinorUnits}
            />
          ))}
          {isChanged && (
            <div className={styles['save']}>
              <p className={styles['changed']}>
                Balances changed. Run Preview again before confirming.
              </p>
              <button type="submit" className={controls['primaryButton']} disabled={isSaving}>
                Save balances and preview
              </button>
            </div>
          )}
          {saveError !== undefined && (
            <p role="alert" className={styles['saveError']}>
              The balances were not saved: {saveError}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
