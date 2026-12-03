import type { ReactNode } from 'react';

import {
  AccountBalanceSummary,
  type BalanceSummary,
} from '@/features/summary/components/account-balance-summary';
import { type CurrencyMinorUnitsLoad, readMinorUnits } from '@/lib/format-money';

export function readBalanceRenderer({
  baseCurrency,
  currencyMinorUnitsLoad,
  isDetailed,
}: Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  isDetailed: boolean;
}>): ((balance: Readonly<BalanceSummary>) => ReactNode) | undefined {
  if (currencyMinorUnitsLoad.status !== 'success') {
    return undefined;
  }

  const baseMinorUnits = readMinorUnits({
    currencyMinorUnits: currencyMinorUnitsLoad.currencyMinorUnits,
    currency: baseCurrency,
  });

  function renderBalance(balance: Readonly<BalanceSummary>) {
    return (
      <AccountBalanceSummary
        balance={balance}
        baseCurrency={baseCurrency}
        baseMinorUnits={baseMinorUnits}
        isDetailed={isDetailed}
      />
    );
  }

  return renderBalance;
}
