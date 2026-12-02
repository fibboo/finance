import type { ReactNode } from 'react';

import { AccountBalanceSummary } from '@/features/summary/components/account-balance-summary';
import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnitsLoad, readMinorUnits } from '@/lib/format-money';

type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

export function readBalanceRenderer({
  baseCurrency,
  currencyMinorUnitsLoad,
  isDetailed,
}: Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  isDetailed: boolean;
}>): ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined {
  if (currencyMinorUnitsLoad.status !== 'success') {
    return undefined;
  }

  const baseMinorUnits = readMinorUnits({
    currencyMinorUnits: currencyMinorUnitsLoad.currencyMinorUnits,
    currency: baseCurrency,
  });

  function renderBalance(typeBalance: Readonly<AccountTypeBalance>) {
    return (
      <AccountBalanceSummary
        balance={typeBalance}
        baseCurrency={baseCurrency}
        baseMinorUnits={baseMinorUnits}
        isDetailed={isDetailed}
      />
    );
  }

  return renderBalance;
}
