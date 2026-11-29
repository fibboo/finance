import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import { readAccountCurrency } from '../schemas/transaction-form';

type Account = components['schemas']['Account'];

export function readMoneyAccountNote({
  account,
  currencyMinorUnits,
}: Readonly<{ account: Readonly<Account>; currencyMinorUnits: CurrencyMinorUnits }>): string {
  const currency = readAccountCurrency(account);
  const note = formatMoney({
    amount: Number(account.balance),
    currency,
    minorUnits: readMinorUnits({ currencyMinorUnits, currency }),
  });
  return note;
}
