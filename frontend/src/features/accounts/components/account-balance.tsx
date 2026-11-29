import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import styles from './account-balance.module.css';
import { readEstimatedBaseBalance } from './account-estimate';
import { readAccountRateText } from './account-rate';

type Account = components['schemas']['Account'];

type AccountBalanceProps = Readonly<{
  account: Readonly<Account>;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
  isInline: boolean;
}>;

export function AccountBalance({
  account,
  baseCurrency,
  currencyMinorUnits,
  isInline,
}: AccountBalanceProps) {
  const currency = account.currency ?? baseCurrency;
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const estimatedBaseBalance = readEstimatedBaseBalance(account);
  const rateText = readAccountRateText({ account, baseCurrency });
  return (
    <div className={isInline ? styles['inlineAmounts'] : styles['amounts']}>
      <span
        className={`${styles['balance'] ?? ''} ${Number(account.balance) < 0 ? (styles['debt'] ?? '') : ''}`}
      >
        {formatMoney({
          amount: Number(account.balance),
          currency,
          minorUnits: readMinorUnits({ currencyMinorUnits, currency }),
        })}
      </span>
      <span className={styles['baseBalance']}>
        {estimatedBaseBalance === null ? (
          formatMoney({
            amount: Number(account.base_currency_balance),
            currency: baseCurrency,
            minorUnits: baseMinorUnits,
          })
        ) : (
          <EstimatedAmount
            amount={estimatedBaseBalance}
            currency={baseCurrency}
            minorUnits={baseMinorUnits}
          />
        )}
        {rateText !== undefined && ` · rate ${rateText}`}
      </span>
    </div>
  );
}
