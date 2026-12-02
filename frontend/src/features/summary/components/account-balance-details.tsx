import type { components } from '@/lib/api-schema';
import { formatRateEquation } from '@/lib/format-money';

import styles from './account-balance-details.module.css';
import type { BalanceSummary } from './account-balance-summary';

const RATE_FRACTION_DIGITS = 2;
const ESTIMATE_RATE_NOTICE = 'Unknown account rates use public market data.';
const ESTIMATE_UNAVAILABLE_NOTICE =
  'Estimate unavailable: some balances have no rate yet and are left out of this total.';

type CurrencyRate = components['schemas']['CurrencyRate'];

type AccountBalanceDetailsProps = Readonly<{
  balance: Readonly<BalanceSummary>;
  baseCurrency: string;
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

function readIsPartial(balance: Readonly<BalanceSummary>): boolean {
  const isPartial = balance.has_unvalued_balance && balance.estimated_total_balance === null;
  return isPartial;
}

export function readHasBalanceDetails(balance: Readonly<BalanceSummary>): boolean {
  const hasBalanceDetails = readIsPartial(balance) || balance.estimate_rates.length > 0;
  return hasBalanceDetails;
}

export function AccountBalanceDetails({ balance, baseCurrency }: AccountBalanceDetailsProps) {
  const rateEquations = readRateEquations({
    estimateRates: balance.estimate_rates,
    baseCurrency,
  });
  return (
    <>
      {readIsPartial(balance) && <p className={styles['notice']}>{ESTIMATE_UNAVAILABLE_NOTICE}</p>}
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
    </>
  );
}
