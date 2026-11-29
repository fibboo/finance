import { z } from 'zod';

import { createAmountPattern, formatAmountExample, readSubmittedAmount } from '@/lib/amount-input';
import type { components } from '@/lib/api-schema';
import { DATE_TEXT_PLACEHOLDER, readIsoDate } from '@/lib/format-date';

type Account = components['schemas']['Account'];
type AdjustmentRequest = components['schemas']['AdjustmentRequest'];
type MovementRequest = components['schemas']['MovementRequest'];

const COMMENT_MIN_LENGTH = 3;
export const COMMENT_MAX_LENGTH = 256;
const ADJUSTMENT_ACCOUNT_ERROR = 'Choose the account to adjust';
const EXPENSE_SOURCE_ERROR = 'Choose the account you paid from';
const INCOME_SOURCE_ERROR = 'Choose the income source';
const INCOME_ACCOUNT_ERROR = 'Choose the account you received to';
const TRANSFER_SOURCE_ERROR = 'Choose the account you sent from';
const TRANSFER_DESTINATION_ERROR = 'Choose the account you sent to';

const skippedTextSchema = z.string().transform(() => null);

export function readAccountCurrency(account: Readonly<Account>): string {
  if (account.currency === null) {
    throw new Error(`The money account ${account.id} has no currency.`);
  }

  return account.currency;
}

function readBalanceText({
  amountText,
  minorUnits,
}: Readonly<{ amountText: string; minorUnits: number }>): string | undefined {
  const plainAmount = readSubmittedAmount({ amountText, minorUnits });
  const amount = createAmountPattern({ isSigned: true, isDraft: false, minorUnits }).test(
    plainAmount,
  )
    ? plainAmount
    : undefined;
  return amount;
}

function isPositiveAmount({
  amount,
  minorUnits,
}: Readonly<{ amount: string; minorUnits: number }>): boolean {
  const isPositive =
    createAmountPattern({ isSigned: false, isDraft: false, minorUnits }).test(amount) &&
    Number(amount) > 0;
  return isPositive;
}

function createTransactionDateSchema(today: string) {
  const transactionDateSchema = z
    .string()
    .transform((text) => readIsoDate(text))
    .pipe(z.string({ error: `Enter a date as ${DATE_TEXT_PLACEHOLDER}` }))
    .refine((isoDate) => isoDate <= today, { error: 'Choose a date up to today' });
  return transactionDateSchema;
}

const commentSchema = z
  .string()
  .trim()
  .refine((comment) => comment === '' || comment.length >= COMMENT_MIN_LENGTH, {
    error: `Write at least ${String(COMMENT_MIN_LENGTH)} characters`,
  })
  .transform((comment) => (comment === '' ? null : comment));

function createAmountSchema({
  error,
  minorUnits,
}: Readonly<{ error: string; minorUnits: number }>) {
  const amountSchema = z
    .string()
    .transform((amountText) => readSubmittedAmount({ amountText, minorUnits }))
    .refine((amount) => isPositiveAmount({ amount, minorUnits }), { error });
  return amountSchema;
}

function createMovementFieldsSchema(today: string) {
  const movementFieldsSchema = z.object({
    from_account_id: z.string(),
    to_account_id: z.string(),
    location_id: skippedTextSchema,
    source_amount: skippedTextSchema,
    source_currency: skippedTextSchema,
    is_paid_in_another_currency: z.boolean(),
    destination_amount: skippedTextSchema,
    destination_currency: skippedTextSchema,
    base_currency_amount: skippedTextSchema,
    income_period: skippedTextSchema,
    transaction_date: createTransactionDateSchema(today),
    comment: commentSchema,
  });
  return movementFieldsSchema;
}

export type MovementFormValues = z.input<ReturnType<typeof createMovementFieldsSchema>>;

export type MovementFormSchema = z.ZodType<MovementRequest, MovementFormValues>;

export function isBaseCurrencyAmountNeeded({
  account,
  baseCurrency,
}: Readonly<{ account: Readonly<Account> | undefined; baseCurrency: string }>): boolean {
  const isNeeded =
    account !== undefined &&
    account.currency !== baseCurrency &&
    Number(account.base_currency_rate) <= 0;
  return isNeeded;
}

export function createAdjustmentFormSchema({
  account,
  isBaseCurrencyAmountAsked,
  baseCurrency,
  amountMinorUnits,
  baseMinorUnits,
  today,
}: Readonly<{
  account: Readonly<Account> | undefined;
  isBaseCurrencyAmountAsked: boolean;
  baseCurrency: string;
  amountMinorUnits: number;
  baseMinorUnits: number;
  today: string;
}>) {
  const adjustmentFormSchema = z
    .object({
      account_id: z
        .string()
        .min(1, ADJUSTMENT_ACCOUNT_ERROR)
        .refine(() => account !== undefined, {
          error: ADJUSTMENT_ACCOUNT_ERROR,
        }),
      amount: z
        .string()
        .transform((amountText) => readBalanceText({ amountText, minorUnits: amountMinorUnits }))
        .pipe(
          z.string({
            error: `Enter the amount, like ${formatAmountExample({ amount: '-150.00', minorUnits: amountMinorUnits })}`,
          }),
        )
        .refine((amount) => Number(amount) !== 0, { error: 'Enter an amount other than zero' }),
      base_currency_amount: isBaseCurrencyAmountAsked
        ? z
            .string()
            .transform((amountText) =>
              readSubmittedAmount({ amountText, minorUnits: baseMinorUnits }),
            )
            .transform((amount) => (amount === '' ? null : amount))
            .refine(
              (amount) =>
                amount === null || isPositiveAmount({ amount, minorUnits: baseMinorUnits }),
              {
                error: `Enter the amount in ${baseCurrency}, like ${formatAmountExample({ amount: '42.80', minorUnits: baseMinorUnits })}`,
              },
            )
        : skippedTextSchema,
      transaction_date: createTransactionDateSchema(today),
      comment: commentSchema,
    })
    .transform((values, context) => {
      if (account === undefined) {
        context.addIssue({
          code: 'custom',
          path: ['account_id'],
          message: ADJUSTMENT_ACCOUNT_ERROR,
        });
        return z.NEVER;
      }

      const adjustment = {
        account_id: values.account_id,
        amount: values.amount,
        base_currency_amount: values.base_currency_amount,
        transaction_date: values.transaction_date,
        comment: values.comment,
      } satisfies AdjustmentRequest & { account_id: string };
      return adjustment;
    });
  return adjustmentFormSchema;
}

export type AdjustmentFormValues = z.input<ReturnType<typeof createAdjustmentFormSchema>>;

export function readPreviousMonth(isoDate: string): string {
  const monthStart = new Date(
    Date.UTC(Number(isoDate.slice(0, 4)), Number(isoDate.slice(5, 7)) - 2, 1),
  );
  const previousMonth = monthStart.toISOString().slice(0, 10);
  return previousMonth;
}

function createChosenTextSchema({ isAsked, error }: Readonly<{ isAsked: boolean; error: string }>) {
  const chosenTextSchema = isAsked ? z.string().min(1, error) : skippedTextSchema;
  return chosenTextSchema;
}

function createAskedAmountSchema({
  isAsked,
  error,
  minorUnits,
}: Readonly<{ isAsked: boolean; error: string; minorUnits: number }>) {
  const askedAmountSchema = isAsked ? createAmountSchema({ error, minorUnits }) : skippedTextSchema;
  return askedAmountSchema;
}

function addAccountIssue({
  context,
  field,
  message,
}: Readonly<{
  context: z.RefinementCtx;
  field: 'from_account_id' | 'to_account_id';
  message: string;
}>): void {
  context.addIssue({ code: 'custom', path: [field], message });
}

export function createIncomeFormSchema({
  destinationCurrency,
  isPaidInAnotherCurrency,
  isBaseCurrencyAmountAsked,
  baseCurrency,
  sourceMinorUnits,
  destinationMinorUnits,
  baseMinorUnits,
  today,
}: Readonly<{
  destinationCurrency: string | undefined;
  isPaidInAnotherCurrency: boolean;
  isBaseCurrencyAmountAsked: boolean;
  baseCurrency: string;
  sourceMinorUnits: number;
  destinationMinorUnits: number;
  baseMinorUnits: number;
  today: string;
}>): MovementFormSchema {
  const incomeFormSchema = createMovementFieldsSchema(today)
    .extend({
      from_account_id: z.string().min(1, INCOME_SOURCE_ERROR),
      to_account_id: z.string().min(1, INCOME_ACCOUNT_ERROR),
      source_amount: createAskedAmountSchema({
        isAsked: isPaidInAnotherCurrency,
        error: `Enter the paid amount, like ${formatAmountExample({ amount: '120.00', minorUnits: sourceMinorUnits })}`,
        minorUnits: sourceMinorUnits,
      }),
      source_currency: createChosenTextSchema({
        isAsked: isPaidInAnotherCurrency,
        error: 'Choose the paid currency',
      }),
      destination_amount: createAmountSchema({
        error: `Enter the amount received, like ${formatAmountExample({ amount: '3200.00', minorUnits: destinationMinorUnits })}`,
        minorUnits: destinationMinorUnits,
      }),
      base_currency_amount: createAskedAmountSchema({
        isAsked: isBaseCurrencyAmountAsked,
        error: `Enter the amount in ${baseCurrency}, like ${formatAmountExample({ amount: '42.80', minorUnits: baseMinorUnits })}`,
        minorUnits: baseMinorUnits,
      }),
      income_period: z.string(),
    })
    .transform((values, context) => {
      if (destinationCurrency === undefined) {
        addAccountIssue({ context, field: 'to_account_id', message: INCOME_ACCOUNT_ERROR });
        return z.NEVER;
      }

      const income = {
        from_account_id: values.from_account_id,
        to_account_id: values.to_account_id,
        source_amount: values.source_amount ?? values.destination_amount,
        source_currency: values.source_currency ?? destinationCurrency,
        destination_amount: values.destination_amount,
        destination_currency: destinationCurrency,
        base_currency_amount: values.base_currency_amount,
        income_period:
          values.income_period === ''
            ? readPreviousMonth(values.transaction_date)
            : values.income_period,
        transaction_date: values.transaction_date,
        comment: values.comment,
      } satisfies MovementRequest;
      return income;
    });
  return incomeFormSchema;
}

export function createTransferFormSchema({
  sourceCurrency,
  destinationCurrency,
  isDestinationAmountAsked,
  sourceMinorUnits,
  destinationMinorUnits,
  today,
}: Readonly<{
  sourceCurrency: string | undefined;
  destinationCurrency: string | undefined;
  isDestinationAmountAsked: boolean;
  sourceMinorUnits: number;
  destinationMinorUnits: number;
  today: string;
}>): MovementFormSchema {
  const transferFormSchema = createMovementFieldsSchema(today)
    .extend({
      from_account_id: z.string().min(1, TRANSFER_SOURCE_ERROR),
      to_account_id: z.string().min(1, TRANSFER_DESTINATION_ERROR),
      source_amount: createAmountSchema({
        error: `Enter the amount sent, like ${formatAmountExample({ amount: '500.00', minorUnits: sourceMinorUnits })}`,
        minorUnits: sourceMinorUnits,
      }),
      destination_amount: createAskedAmountSchema({
        isAsked: isDestinationAmountAsked,
        error: `Enter the amount received, like ${formatAmountExample({ amount: '1455.00', minorUnits: destinationMinorUnits })}`,
        minorUnits: destinationMinorUnits,
      }),
    })
    .transform((values, context) => {
      if (sourceCurrency === undefined) {
        addAccountIssue({ context, field: 'from_account_id', message: TRANSFER_SOURCE_ERROR });
      }

      if (destinationCurrency === undefined) {
        addAccountIssue({
          context,
          field: 'to_account_id',
          message: TRANSFER_DESTINATION_ERROR,
        });
      }

      if (sourceCurrency === undefined || destinationCurrency === undefined) {
        return z.NEVER;
      }

      const transfer = {
        from_account_id: values.from_account_id,
        to_account_id: values.to_account_id,
        source_amount: values.source_amount,
        source_currency: sourceCurrency,
        destination_amount: values.destination_amount,
        destination_currency: destinationCurrency,
        transaction_date: values.transaction_date,
        comment: values.comment,
      } satisfies MovementRequest;
      return transfer;
    });
  return transferFormSchema;
}

export function createExpenseFormSchema({
  sourceCurrency,
  isPaidInAnotherCurrency,
  sourceMinorUnits,
  destinationMinorUnits,
  today,
}: Readonly<{
  sourceCurrency: string | undefined;
  isPaidInAnotherCurrency: boolean;
  sourceMinorUnits: number;
  destinationMinorUnits: number;
  today: string;
}>): MovementFormSchema {
  const expenseFormSchema = createMovementFieldsSchema(today)
    .extend({
      from_account_id: z.string().min(1, EXPENSE_SOURCE_ERROR),
      to_account_id: z.string().min(1, 'Choose a category'),
      location_id: z.string().min(1, 'Choose a location'),
      source_amount: createAmountSchema({
        error: `Enter the amount, like ${formatAmountExample({ amount: '42.80', minorUnits: sourceMinorUnits })}`,
        minorUnits: sourceMinorUnits,
      }),
      destination_amount: createAskedAmountSchema({
        isAsked: isPaidInAnotherCurrency,
        error: `Enter the seller’s amount, like ${formatAmountExample({ amount: '120.00', minorUnits: destinationMinorUnits })}`,
        minorUnits: destinationMinorUnits,
      }),
      destination_currency: createChosenTextSchema({
        isAsked: isPaidInAnotherCurrency,
        error: 'Choose the seller’s currency',
      }),
    })
    .transform((values, context) => {
      if (sourceCurrency === undefined) {
        addAccountIssue({ context, field: 'from_account_id', message: EXPENSE_SOURCE_ERROR });
        return z.NEVER;
      }

      const movement = {
        from_account_id: values.from_account_id,
        to_account_id: values.to_account_id,
        location_id: values.location_id,
        source_amount: values.source_amount,
        source_currency: sourceCurrency,
        destination_amount: values.destination_amount ?? values.source_amount,
        destination_currency: values.destination_currency ?? sourceCurrency,
        transaction_date: values.transaction_date,
        comment: values.comment,
      } satisfies MovementRequest;
      return movement;
    });
  return expenseFormSchema;
}
