import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';

import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import { useToday } from '@/hooks/use-today';
import {
  CURRENCIES_LOAD_ERROR,
  type CurrencyMinorUnitsLoad,
  formatMoney,
  readMinorUnits,
} from '@/lib/format-money';

import { summaryQueries } from '../api/summary-queries';
import styles from './month-summary.module.css';

type SpendingPace = 'onPace' | 'ahead' | 'over';

type MonthProgress = Readonly<{ spentShare: number; elapsedShare: number; pace: SpendingPace }>;

function readMonthProgress({
  month,
  today,
  earned,
  spent,
  left,
}: Readonly<{
  month: string;
  today: string;
  earned: number;
  spent: number;
  left: number;
}>): MonthProgress {
  const [year = 0, monthNumber = 0] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const elapsedDays =
    today < month
      ? 0
      : today.startsWith(month.slice(0, 7))
        ? Number(today.slice(8, 10))
        : daysInMonth;
  const elapsedShare = elapsedDays / daysInMonth;
  const spentShare = earned > 0 ? Math.min(spent / earned, 1) : Number(spent > 0);
  const pace: SpendingPace = left < 0 ? 'over' : spentShare <= elapsedShare ? 'onPace' : 'ahead';
  const monthProgress = { spentShare, elapsedShare, pace };
  return monthProgress;
}

function readPercent(share: number): string {
  const percent = `${String(Math.round(share * 100))}%`;
  return percent;
}

function formatMonthAmount({
  amount,
  currency,
  minorUnits,
  isEstimated = false,
  signDisplay = 'auto',
}: Readonly<{
  amount: number | null;
  currency: string;
  minorUnits: number;
  isEstimated?: boolean;
  signDisplay?: Intl.NumberFormatOptions['signDisplay'];
}>): string {
  if (amount === null) {
    return '—';
  }

  const formattedAmount = formatMoney({ amount, currency, minorUnits, signDisplay });
  const monthAmount = isEstimated ? `≈ ${formattedAmount}` : formattedAmount;
  return monthAmount;
}

type MonthSummaryProps = Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
}>;

export function MonthSummary({ baseCurrency, currencyMinorUnitsLoad }: MonthSummaryProps) {
  const { data: summary, isPending } = useQuery(summaryQueries.current());
  const today = useToday();
  const titleId = useId();
  if (!isPending && summary === undefined) {
    return null;
  }

  if (currencyMinorUnitsLoad.status === 'error') {
    return <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />;
  }

  if (summary === undefined || currencyMinorUnitsLoad.status === 'pending') {
    return (
      <section className={styles['monthSummary']} aria-labelledby={titleId} aria-busy>
        <div className={styles['header']}>
          <h2 id={titleId} className={styles['title']}>
            This month
          </h2>
          <Skeleton className={styles['leftSkeleton']} />
        </div>
        <div className={styles['track']} />
        <div className={styles['legend']}>
          <Skeleton className={styles['legendSkeleton']} />
          <Skeleton className={styles['legendSkeleton']} />
        </div>
      </section>
    );
  }

  const { currencyMinorUnits } = currencyMinorUnitsLoad;
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const amountScale = 10 ** baseMinorUnits;
  const earned = Number(summary.earned);
  const hasUnvaluedIncomeCosts = summary.has_unvalued_income_costs;
  const hasUnvaluedPersonalSpending = summary.has_unvalued_personal_spending;
  const hasUnvaluedSpending = hasUnvaluedIncomeCosts || hasUnvaluedPersonalSpending;
  const incomeCosts = hasUnvaluedIncomeCosts
    ? summary.estimated_income_costs == null
      ? null
      : Number(summary.estimated_income_costs)
    : Number(summary.income_costs ?? 0);
  const personalSpending = hasUnvaluedPersonalSpending
    ? summary.estimated_personal_spending == null
      ? null
      : Number(summary.estimated_personal_spending)
    : Number(summary.personal_spending ?? summary.spent);
  const spent =
    incomeCosts === null || personalSpending === null
      ? null
      : (Math.round(incomeCosts * amountScale) + Math.round(personalSpending * amountScale)) /
        amountScale;
  const netIncome =
    incomeCosts === null
      ? null
      : (Math.round(earned * amountScale) - Math.round(incomeCosts * amountScale)) / amountScale;
  const left =
    spent === null
      ? null
      : (Math.round(earned * amountScale) - Math.round(spent * amountScale)) / amountScale;
  const { spentShare, elapsedShare, pace } = readMonthProgress({
    month: summary.month,
    today,
    earned,
    spent: spent ?? 0,
    left: left ?? 0,
  });
  return (
    <section className={styles['monthSummary']} aria-labelledby={titleId} aria-busy={isPending}>
      <div className={styles['header']}>
        <h2 id={titleId} className={styles['title']}>
          This month
        </h2>
        <p className={styles['left']}>
          Left{' '}
          <span className={left !== null && left < 0 ? styles['danger'] : styles['amount']}>
            {formatMonthAmount({
              amount: left,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              isEstimated: hasUnvaluedSpending,
            })}
          </span>
        </p>
      </div>
      <div className={styles['track']} aria-hidden="true">
        {spent !== null && (
          <div className={styles[pace]} style={{ width: readPercent(spentShare) }} />
        )}
        <div className={styles['today']} style={{ left: readPercent(elapsedShare) }} />
      </div>
      <p className="visually-hidden">
        {spent === null
          ? 'Spending progress unavailable'
          : `${readPercent(spentShare)} of the earnings spent, ${readPercent(elapsedShare)} of the month gone`}
      </p>
      <dl className={styles['legend']}>
        <div className={styles['figure']}>
          <dt>Spent</dt>
          <dd className={styles['amount']}>
            {formatMonthAmount({
              amount: spent === null ? null : -spent,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
              isEstimated: hasUnvaluedSpending,
            })}
          </dd>
        </div>
        <div className={styles['figure']}>
          <dt>Gross</dt>
          <dd className={earned > 0 ? styles['accent'] : styles['amount']}>
            {formatMoney({
              amount: earned,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
            })}
          </dd>
        </div>
      </dl>
      <dl className={styles['incomeBreakdown']}>
        <div className={styles['incomeLine']}>
          <dt>Income costs</dt>
          <dd>
            {formatMonthAmount({
              amount: incomeCosts === null ? null : -incomeCosts,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
              isEstimated: hasUnvaluedIncomeCosts,
            })}
          </dd>
        </div>
        <div className={styles['incomeLine']}>
          <dt>Net income</dt>
          <dd className={netIncome !== null && netIncome < 0 ? styles['danger'] : styles['accent']}>
            {formatMonthAmount({
              amount: netIncome,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              isEstimated: hasUnvaluedIncomeCosts,
            })}
          </dd>
        </div>
        <div className={styles['incomeLine']}>
          <dt>Personal spending</dt>
          <dd>
            {formatMonthAmount({
              amount: personalSpending === null ? null : -personalSpending,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
              isEstimated: hasUnvaluedPersonalSpending,
            })}
          </dd>
        </div>
      </dl>
    </section>
  );
}
