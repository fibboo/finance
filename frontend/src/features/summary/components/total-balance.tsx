import { useQuery } from '@tanstack/react-query';

import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import {
  CURRENCIES_LOAD_ERROR,
  type CurrencyMinorUnitsLoad,
  formatMoney,
  formatRateEquation,
  readMinorUnits,
} from '@/lib/format-money';

import { summaryQueries } from '../api/summary-queries';
import styles from './total-balance.module.css';

const RATE_FRACTION_DIGITS = 2;
const ESTIMATE_RATE_NOTICE = 'Unknown account rates use public market data.';

type TotalBalanceProps = Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
}>;

export function TotalBalance({ baseCurrency, currencyMinorUnitsLoad }: TotalBalanceProps) {
  const { data: summary, isPending } = useQuery(summaryQueries.current());
  if (!isPending && summary === undefined) {
    return null;
  }

  if (currencyMinorUnitsLoad.status === 'error') {
    return <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />;
  }

  if (summary === undefined || currencyMinorUnitsLoad.status === 'pending') {
    return (
      <p className={styles['totalBalanceSkeleton']}>
        <Skeleton className={styles['labelSkeleton']} />
        <Skeleton className={styles['amountSkeleton']} />
      </p>
    );
  }

  const rateEquations = summary.estimate_rates.flatMap(({ currency, rate }) => {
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
  const baseMinorUnits = readMinorUnits({
    currencyMinorUnits: currencyMinorUnitsLoad.currencyMinorUnits,
    currency: baseCurrency,
  });
  return (
    <div className={styles['balanceWithRates']}>
      <p className={styles['totalBalance']}>
        <span className={styles['label']}>Total balance · {baseCurrency}</span>
        {summary.estimated_total_balance === null ? (
          <span className={styles['amount']}>
            {formatMoney({
              amount: Number(summary.total_balance),
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
            })}
          </span>
        ) : (
          <span className={styles['amount']}>
            <EstimatedAmount
              amount={Number(summary.estimated_total_balance)}
              currency={baseCurrency}
              minorUnits={baseMinorUnits}
              isMuted={false}
            />
          </span>
        )}
      </p>
      {rateEquations.length > 0 && (
        <div className={styles['rates']}>
          <ul className={styles['rateList']} aria-label="Applied exchange rates">
            {rateEquations.map(({ currency, equation }) => (
              <li key={currency}>{equation}</li>
            ))}
          </ul>
          <details className={styles['rateNotice']}>
            <summary
              className={styles['rateNoticeText']}
              title={ESTIMATE_RATE_NOTICE}
              onBlur={(event) => {
                const notice = event.currentTarget.closest('details');
                if (notice !== null && !notice.contains(event.relatedTarget)) {
                  notice.open = false;
                }
              }}
              onKeyDown={(event) => {
                const notice = event.currentTarget.closest('details');
                if (event.key === 'Escape' && notice !== null) {
                  notice.open = false;
                }
              }}
              onClick={(event) => {
                if (event.currentTarget.scrollWidth <= event.currentTarget.clientWidth) {
                  event.preventDefault();
                }
              }}
            >
              {ESTIMATE_RATE_NOTICE}
            </summary>
            <p className={styles['rateNoticeFull']}>{ESTIMATE_RATE_NOTICE}</p>
          </details>
        </div>
      )}
    </div>
  );
}
