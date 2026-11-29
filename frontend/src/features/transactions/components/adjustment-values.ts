import { isMoneyAccountKind } from '@/lib/account-kinds';
import { formatAmountText } from '@/lib/amount-input';
import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';
import { type CurrencyMinorUnits, readMinorUnits } from '@/lib/format-money';

import type { AdjustmentFormValues } from '../schemas/transaction-form';
import { readAmountFieldText } from './movement-values';

type Transaction = components['schemas']['Transaction'];
type Posting = components['schemas']['Posting'];

export function readAdjustmentPosting(transaction: Readonly<Transaction>): Posting {
  const posting = transaction.postings.find((candidate) =>
    isMoneyAccountKind(candidate.account.kind),
  );
  if (posting === undefined) {
    throw new Error(`The adjustment ${transaction.id} has no posting of a money account.`);
  }

  return posting;
}

export function readAdjustmentValues({
  transaction,
  isBaseCurrencyAmountEntered,
  baseCurrency,
  currencyMinorUnits,
}: Readonly<{
  transaction: Readonly<Transaction>;
  isBaseCurrencyAmountEntered: boolean;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
}>): AdjustmentFormValues {
  const posting = readAdjustmentPosting(transaction);
  const adjustmentValues = {
    account_id: posting.account.id,
    amount: formatAmountText({
      plainAmount: posting.amount,
      minorUnits: readMinorUnits({ currencyMinorUnits, currency: posting.currency }),
    }),
    base_currency_amount:
      isBaseCurrencyAmountEntered && transaction.base_currency_amount !== null
        ? readAmountFieldText({
            amount: transaction.base_currency_amount,
            minorUnits: readMinorUnits({ currencyMinorUnits, currency: baseCurrency }),
          })
        : '',
    transaction_date: toDateText(transaction.transaction_date),
    comment: transaction.comment ?? '',
  } satisfies AdjustmentFormValues;
  return adjustmentValues;
}
