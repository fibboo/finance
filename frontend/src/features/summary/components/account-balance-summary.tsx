import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import type { components } from '@/lib/api-schema';
import { formatMoney } from '@/lib/format-money';

import { AccountBalanceDetails } from './account-balance-details';
import styles from './account-balance-summary.module.css';

const PARTIAL_LABEL = 'Partial';

export type BalanceSummary = Pick<
  components['schemas']['AccountBalanceSummary'],
  'total_balance' | 'estimated_total_balance' | 'has_unvalued_balance' | 'estimate_rates'
>;

type AccountBalanceSummaryProps = Readonly<{
  balance: Readonly<BalanceSummary>;
  baseCurrency: string;
  baseMinorUnits: number;
  isDetailed: boolean;
}>;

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
      <AccountBalanceDetails balance={balance} baseCurrency={baseCurrency} />
    </div>
  );
}
