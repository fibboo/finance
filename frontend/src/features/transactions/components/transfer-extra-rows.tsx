import { useFormContext, useWatch } from 'react-hook-form';

import { AmountCalculator } from '@/components/amount-calculator/amount-calculator';
import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnits, readMinorUnits } from '@/lib/format-money';

import type { MovementFormValues } from '../schemas/transaction-form';
import { readAmountInputProps } from '@/lib/amount-input-props';
import { InputRow } from './input-row';
import { readExchangeRateEquation } from './movement-config';
import styles from './transaction-form.module.css';

type MovementRequest = components['schemas']['MovementRequest'];

type TransferExtraRowsProps = Readonly<{
  sourceCurrency: string | undefined;
  destinationCurrency: string | undefined;
  isDestinationAmountAsked: boolean;
  currencyMinorUnits: CurrencyMinorUnits;
}>;

export function TransferExtraRows({
  sourceCurrency,
  destinationCurrency,
  isDestinationAmountAsked,
  currencyMinorUnits,
}: TransferExtraRowsProps) {
  const { control, register, setValue, formState } = useFormContext<
    MovementFormValues,
    unknown,
    MovementRequest
  >();
  const [sourceAmount, destinationAmount] = useWatch({
    control,
    name: ['source_amount', 'destination_amount'],
  });
  if (!isDestinationAmountAsked || destinationCurrency === undefined) {
    return null;
  }

  const destinationMinorUnits = readMinorUnits({
    currencyMinorUnits,
    currency: destinationCurrency,
  });
  return (
    <div className={[styles['rows'], styles['currencyGroup']].join(' ')}>
      <InputRow
        label="Amount received"
        input={readAmountInputProps({
          registration: register('destination_amount'),
          isNegativeAllowed: false,
          minorUnits: destinationMinorUnits,
        })}
        suffix={
          <>
            <AmountCalculator
              label="amount received"
              value={destinationAmount}
              currency={destinationCurrency}
              minorUnits={destinationMinorUnits}
              onApply={(amount) => {
                setValue('destination_amount', amount, { shouldDirty: true, shouldValidate: true });
              }}
            />
            {destinationCurrency}
          </>
        }
        hint={readExchangeRateEquation({
          amountText: destinationAmount,
          currency: destinationCurrency,
          referenceText: sourceAmount,
          referenceCurrency: sourceCurrency,
        })}
        error={formState.errors.destination_amount?.message}
      />
    </div>
  );
}
