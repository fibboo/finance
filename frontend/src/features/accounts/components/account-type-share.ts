import type { components } from '@/lib/api-schema';

type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

export type AccountTypeShare = Readonly<{
  percent: number;
  text: string;
  isOwed: boolean;
}>;

function readBalanceValue(typeBalance: Readonly<AccountTypeBalance>): number {
  const balanceValue = Number(typeBalance.estimated_total_balance ?? typeBalance.total_balance);
  return balanceValue;
}

export function readAccountTypeShare({
  typeBalance,
  typeBalances,
}: Readonly<{
  typeBalance: Readonly<AccountTypeBalance>;
  typeBalances: readonly Readonly<AccountTypeBalance>[];
}>): AccountTypeShare | undefined {
  const assetsTotal = typeBalances
    .map(readBalanceValue)
    .filter((balanceValue) => balanceValue > 0)
    .reduce((total, balanceValue) => total + balanceValue, 0);
  if (assetsTotal <= 0) {
    return undefined;
  }

  const balanceValue = readBalanceValue(typeBalance);
  const percent = Math.round((Math.abs(balanceValue) / assetsTotal) * 100);
  const percentText = percent === 0 && balanceValue !== 0 ? '<1%' : `${String(percent)}%`;
  const isOwed = balanceValue < 0;
  const share = {
    percent,
    text: isOwed ? `${percentText} of assets owed` : `${percentText} of assets`,
    isOwed,
  };
  return share;
}
