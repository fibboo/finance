import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import type { components } from '@/lib/api-schema';
import { formatMoney, formatRateEquation } from '@/lib/format-money';

import styles from './account-balance-summary.module.css';

const RATE_FRACTION_DIGITS = 2;
const ESTIMATE_RATE_NOTICE = 'Unknown account rates use public market data.';
const PARTIAL_LABEL = 'Partial';
const ESTIMATE_UNAVAILABLE_NOTICE =
  'Estimate unavailable: some balances have no rate yet and are left out of this total.';

type BalanceSummary = Pick<
  components['schemas']['AccountBalanceSummary'],
  'total_balance' | 'estimated_total_balance' | 'has_unvalued_balance' | 'estimate_rates'
>;

type CurrencyRate = components['schemas']['CurrencyRate'];

type AccountBalanceSummaryProps = Readonly<{
  balance: Readonly<BalanceSummary>;
  baseCurrency: string;
  baseMinorUnits: number;
  isDetailed: boolean;
}>;

function readRateEquations({
  estimateRates,
  baseCurrency,
}: Readonly<{
  estimateRates: readonly CurrencyRate[];
  baseCurrency: string;
}>): readonly Readonly<{ currency: string; equation: string }>[] {
  const rateEquations = estimateRates.flatMap(({ currency, rate }) => {
    const baseCurrencyRate = Number(rate);
    if (!Number.isFinite(baseCurrencyRate) || baseCurrencyRate <= 0) {
      return [];
    }

    const equation =
      baseCurrencyRate >= 1
        ? formatRateEquation({
            unitCurrency: currency,
            rate: baseCurrencyRate,
            rateCurrency: baseCurrency,
            fractionDigits: RATE_FRACTION_DIGITS,
          })
        : formatRateEquation({
            unitCurrency: baseCurrency,
            rate: 1 / baseCurrencyRate,
            rateCurrency: currency,
            fractionDigits: RATE_FRACTION_DIGITS,
          });
    return [{ currency, equation }];
  });
  return rateEquations;
}

function readAmountClassName(balance: Readonly<BalanceSummary>): string | undefined {
  const amount = Number(balance.estimated_total_balance ?? balance.total_balance);
  const amountClassName = amount < 0 ? styles['debtAmount'] : styles['amount'];
  return amountClassName;
}

export function AccountBalanceSummary({
  balance,
  baseCurrency,
  baseMinorUnits,
  isDetailed,
}: AccountBalanceSummaryProps) {
  const isPartial = balance.has_unvalued_balance && balance.estimated_total_balance === null;
  const rateEquations = readRateEquations({
    estimateRates: balance.estimate_rates,
    baseCurrency,
  });
  const amount = (
    <span className={readAmountClassName(balance)}>
      {balance.estimated_total_balance === null ? (
        formatMoney({
          amount: Number(balance.total_balance),
          currency: baseCurrency,
          minorUnits: baseMinorUnits,
        })
      ) : (
        <EstimatedAmount
          amount={Number(balance.estimated_total_balance)}
          currency={baseCurrency}
          minorUnits={baseMinorUnits}
          isMuted={false}
        />
      )}
      {isPartial && <span className={styles['partial']}> {PARTIAL_LABEL}</span>}
    </span>
  );
  if (!isDetailed) {
    return amount;
  }

  return (
    <div className={styles['detailedBalance']}>
      {amount}
      {isPartial && <p className={styles['notice']}>{ESTIMATE_UNAVAILABLE_NOTICE}</p>}
      {rateEquations.length > 0 && (
        <div className={styles['rates']}>
          <ul className={styles['rateList']} aria-label="Applied exchange rates">
            {rateEquations.map(({ currency, equation }) => (
              <li key={currency}>{equation}</li>
            ))}
          </ul>
          <p className={styles['notice']}>{ESTIMATE_RATE_NOTICE}</p>
        </div>
      )}
    </div>
  );
}
