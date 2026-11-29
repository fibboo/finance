import type { ChangeEvent } from 'react';
import { useFormContext, useWatch } from 'react-hook-form';

import { AmountCalculator } from '@/components/amount-calculator/amount-calculator';
import type { components } from '@/lib/api-schema';
import { reformatAmountText } from '@/lib/amount-input';
import type { CurrencyMinorUnits } from '@/lib/format-money';

import type { MovementFormValues } from '../schemas/transaction-form';
import { ForeignAmountRow } from './foreign-amount-row';
import { readExchangeRateEquation, readFieldMinorUnits } from './movement-config';

type DictionaryItem = components['schemas']['DictionaryItem'];
type MovementRequest = components['schemas']['MovementRequest'];

type ExpenseExtraRowsProps = Readonly<{
  currencies: readonly DictionaryItem[];
  accountCurrency: string | undefined;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
}>;

export function ExpenseExtraRows({
  currencies,
  accountCurrency,
  baseCurrency,
  currencyMinorUnits,
}: ExpenseExtraRowsProps) {
  const { control, register, getValues, setValue, formState } = useFormContext<
    MovementFormValues,
    unknown,
    MovementRequest
  >();
  const [isPaidInAnotherCurrency, amountText, currency, referenceText] = useWatch({
    control,
    name: [
      'is_paid_in_another_currency',
      'destination_amount',
      'destination_currency',
      'source_amount',
    ],
  });
  if (!isPaidInAnotherCurrency) {
    return null;
  }

  const amountMinorUnits = readFieldMinorUnits({ currencyMinorUnits, currency, baseCurrency });
  return (
    <ForeignAmountRow
      action={
        <AmountCalculator
          label="original amount"
          value={amountText}
          currency={currency === '' ? undefined : currency}
          minorUnits={amountMinorUnits}
          onApply={(amount) => {
            setValue('destination_amount', amount, { shouldDirty: true, shouldValidate: true });
          }}
        />
      }
      label="Original amount"
      currencyLabel="Seller’s currency"
      amountRegistration={register('destination_amount')}
      amountMinorUnits={amountMinorUnits}
      currencyRegistration={register('destination_currency', {
        onChange: (event: ChangeEvent<HTMLSelectElement>) => {
          setValue(
            'destination_amount',
            reformatAmountText({
              amountText: getValues('destination_amount'),
              minorUnits: readFieldMinorUnits({
                currencyMinorUnits,
                currency: event.target.value,
                baseCurrency,
              }),
            }),
            { shouldValidate: formState.isSubmitted },
          );
        },
      })}
      currencies={currencies}
      hint={readExchangeRateEquation({
        amountText,
        currency,
        referenceText,
        referenceCurrency: accountCurrency,
      })}
      amountError={formState.errors.destination_amount?.message}
      currencyError={formState.errors.destination_currency?.message}
    />
  );
}
