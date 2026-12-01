import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import controls from './import-controls.module.css';
import styles from './balance-changes.module.css';

type ImportBalanceChange = components['schemas']['ImportBalanceChange'];

type BalanceChangesProps = Readonly<{
  balances: readonly ImportBalanceChange[];
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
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
  baseCurrency,
  currencyMinorUnits,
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
                <tr key={balance.account_id ?? `new:${balance.name}:${balance.currency}`}>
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
                      amount: Number(balance.balance_change),
                      currency: balance.currency,
                      minorUnits,
                      signDisplay: 'exceptZero',
                    })}
                  </td>
                  <td className={styles['number']}>
                    <strong>
                      {formatMoney({
                        amount: Number(balance.balance_after),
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
    </section>
  );
}
