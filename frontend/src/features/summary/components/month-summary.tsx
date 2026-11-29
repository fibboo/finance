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
import { UnvaluedSpending } from './unvalued-spending';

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

  const earned = Number(summary.earned);
  const spent = Number(summary.spent);
  const incomeCosts = Number(summary.income_costs ?? 0);
  const netIncome = Number(summary.net_income ?? summary.earned);
  const personalSpending = Number(summary.personal_spending ?? summary.spent);
  const left = Number(summary.left_over);
  const { currencyMinorUnits } = currencyMinorUnitsLoad;
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const { spentShare, elapsedShare, pace } = readMonthProgress({
    month: summary.month,
    today,
    earned,
    spent,
    left,
  });
  return (
    <section className={styles['monthSummary']} aria-labelledby={titleId} aria-busy={isPending}>
      <div className={styles['header']}>
        <h2 id={titleId} className={styles['title']}>
          This month
        </h2>
        <p className={styles['left']}>
          Left{' '}
          <span className={left < 0 ? styles['danger'] : styles['amount']}>
            {formatMoney({ amount: left, currency: baseCurrency, minorUnits: baseMinorUnits })}
          </span>
        </p>
      </div>
      <div className={styles['track']} aria-hidden="true">
        <div className={styles[pace]} style={{ width: readPercent(spentShare) }} />
        <div className={styles['today']} style={{ left: readPercent(elapsedShare) }} />
      </div>
      <p className="visually-hidden">
        {readPercent(spentShare)} of the earnings spent, {readPercent(elapsedShare)} of the month
        gone
      </p>
      <dl className={styles['legend']}>
        <div className={styles['figure']}>
          <dt>Spent</dt>
          <dd className={styles['amount']}>
            {formatMoney({
              amount: -spent,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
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
            {formatMoney({
              amount: -incomeCosts,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
            })}
          </dd>
        </div>
        <div className={styles['incomeLine']}>
          <dt>Net income</dt>
          <dd className={netIncome < 0 ? styles['danger'] : styles['accent']}>
            {formatMoney({ amount: netIncome, currency: baseCurrency, minorUnits: baseMinorUnits })}
          </dd>
        </div>
        <div className={styles['incomeLine']}>
          <dt>Personal spending</dt>
          <dd>
            {formatMoney({
              amount: -personalSpending,
              currency: baseCurrency,
              minorUnits: baseMinorUnits,
              signDisplay: 'exceptZero',
            })}
          </dd>
        </div>
      </dl>
      {summary.unvalued_spent.length > 0 && (
        <p className={styles['valuationNote']}>
          Gross, net and spending include valued transactions only.
        </p>
      )}
      {summary.unvalued_spent.length > 0 && (
        <UnvaluedSpending
          unvaluedSpent={summary.unvalued_spent}
          estimatedUnvaluedSpent={summary.estimated_unvalued_spent}
          baseCurrency={baseCurrency}
          currencyMinorUnits={currencyMinorUnits}
        />
      )}
    </section>
  );
}
