import { zodResolver } from '@hookform/resolvers/zod';
import { type QueryKey, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { type Resolver, useForm, useWatch } from 'react-hook-form';
import type { z } from 'zod';

import { type CreateFormProps, EntityPicker } from '@/components/entity-picker/entity-picker';
import { AmountCalculator } from '@/components/amount-calculator/amount-calculator';
import { useToday } from '@/hooks/use-today';
import { readAccountColor } from '@/lib/account-colors';
import type { AccountOptionChoices } from '@/lib/account-option-metadata';
import type { components } from '@/lib/api-schema';
import { readIsoDate, toDateText } from '@/lib/format-date';
import { readAmountNumber, reformatAmountText } from '@/lib/amount-input';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import type { AdjustmentTransactionType } from '../api/new-transaction';
import { transactionMutations } from '../api/transaction-mutations';
import { transactionQueries } from '../api/transaction-queries';
import {
  type AdjustmentFormValues,
  COMMENT_MAX_LENGTH,
  createAdjustmentFormSchema,
  isBaseCurrencyAmountNeeded,
  readAccountCurrency,
} from '../schemas/transaction-form';
import { readAdjustmentPosting, readAdjustmentValues } from './adjustment-values';
import { AmountField } from './amount-field';
import { BaseCurrencyAmountRow } from './base-currency-amount-row';
import { CalendarButton } from './calendar-button';
import { readDateInputProps } from './date-input';
import { FormHeader, NEW_TRANSACTION_TITLE, type TypeChoice } from './form-header';
import { InputRow } from './input-row';
import { readBaseCurrencyHint, readEnteredRate, readFieldMinorUnits } from './movement-config';
import { toAccountPickerItem } from './account-picker-item';
import { readMoneyAccountNote } from './money-account-item';
import { addOwnChoices } from './movement-values';
import { PickerRow } from './picker-row';
import { readSaveErrors } from './save-errors';
import styles from './transaction-form.module.css';

type Account = components['schemas']['Account'];
type Transaction = components['schemas']['Transaction'];
type AdjustmentFormOutput = z.output<ReturnType<typeof createAdjustmentFormSchema>>;

const SAVE_ERROR_MESSAGE = "Couldn't save the adjustment. Please try again.";
const FORM_FIELDS = [
  'account_id',
  'amount',
  'base_currency_amount',
  'transaction_date',
  'comment',
] as const;

function readBalanceHint({
  account,
  amountText,
  savedAmount,
  currencyMinorUnits,
}: Readonly<{
  account: Readonly<Account>;
  amountText: string;
  savedAmount: number;
  currencyMinorUnits: CurrencyMinorUnits;
}>): string {
  const currency = readAccountCurrency(account);
  const minorUnits = readMinorUnits({ currencyMinorUnits, currency });
  const balance = Number(account.balance);
  const amount = readAmountNumber(amountText);
  const newBalance =
    amount === undefined || amount === savedAmount
      ? ''
      : ` → ${formatMoney({ amount: balance - savedAmount + amount, currency, minorUnits })}`;
  const hint = `Now ${formatMoney({ amount: balance, currency, minorUnits })}${newBalance}`;
  return hint;
}

function readAdjustmentDate({
  dateText,
  today,
}: Readonly<{ dateText: string; today: string }>): string | undefined {
  const isoDate = readIsoDate(dateText);
  const adjustmentDate = isoDate !== undefined && isoDate <= today ? isoDate : undefined;
  return adjustmentDate;
}

type TransactionFormMode =
  | Readonly<{
      kind: 'create';
      typeChoice: TypeChoice;
      presetAccountId: string | undefined;
      renderMoneyAccountForm: (props: CreateFormProps) => ReactNode;
    }>
  | Readonly<{ kind: 'edit'; transaction: Readonly<Transaction> }>;

type TransactionFormProps = Readonly<{
  optionChoices: AccountOptionChoices;
  mode: TransactionFormMode;
  transactionType: AdjustmentTransactionType;
  moneyAccounts: readonly Account[] | undefined;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
  relatedQueryKeys: readonly QueryKey[];
  onClose: () => void;
}>;

export function TransactionForm({
  mode,
  transactionType,
  moneyAccounts,
  optionChoices,
  baseCurrency,
  currencyMinorUnits,
  relatedQueryKeys,
  onClose,
}: TransactionFormProps) {
  const today = useToday();
  const queryClient = useQueryClient();
  const [isPickingAccount, setIsPickingAccount] = useState(false);
  const [isBaseAmountAsked, setIsBaseAmountAsked] = useState(false);
  const accountRowId = useId();
  const editedPosting = mode.kind === 'edit' ? readAdjustmentPosting(mode.transaction) : undefined;
  const editedTransactionId = mode.kind === 'edit' ? mode.transaction.id : undefined;
  const accounts = addOwnChoices({ choices: moneyAccounts, ownChoices: [editedPosting?.account] });
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const { data: accountOnSavedDate } = useQuery({
    ...transactionQueries.accountOnDate({
      accountId: editedPosting?.account.id,
      date: mode.kind === 'edit' ? mode.transaction.transaction_date : undefined,
      excludedTransactionId: editedTransactionId,
    }),
    staleTime: Infinity,
    refetchInterval: false,
    refetchOnWindowFocus: false,
  });
  const resolver: Resolver<AdjustmentFormValues, unknown, AdjustmentFormOutput> = (
    values,
    context,
    options,
  ) => {
    const listedAccount = accounts?.find((moneyAccount) => moneyAccount.id === values.account_id);
    const listedAccountOnDate = queryClient.getQueryData(
      transactionQueries.accountOnDate({
        accountId: listedAccount?.id,
        date: readAdjustmentDate({ dateText: values.transaction_date, today }),
        excludedTransactionId: editedTransactionId,
      }).queryKey,
    );
    const adjustmentFormSchema = createAdjustmentFormSchema({
      account: listedAccount,
      isBaseCurrencyAmountAsked:
        isBaseAmountAsked ||
        isBaseCurrencyAmountNeeded({
          account: listedAccountOnDate ?? listedAccount,
          baseCurrency,
        }),
      baseCurrency,
      amountMinorUnits: readFieldMinorUnits({
        currencyMinorUnits,
        currency: listedAccount?.currency ?? undefined,
        baseCurrency,
      }),
      baseMinorUnits,
      today,
    });
    return zodResolver(adjustmentFormSchema)(values, context, options);
  };
  const { control, register, handleSubmit, getValues, setError, setValue, clearErrors, formState } =
    useForm<AdjustmentFormValues, unknown, AdjustmentFormOutput>({
      resolver,
      ...(mode.kind === 'edit'
        ? {
            values: readAdjustmentValues({
              transaction: mode.transaction,
              isBaseCurrencyAmountEntered: isBaseCurrencyAmountNeeded({
                account: accountOnSavedDate,
                baseCurrency,
              }),
              baseCurrency,
              currencyMinorUnits,
            }),
            resetOptions: { keepDirtyValues: true },
          }
        : {
            defaultValues: {
              account_id: mode.presetAccountId ?? '',
              amount: '',
              base_currency_amount: '',
              transaction_date: toDateText(today),
              comment: '',
            },
          }),
    });
  const [accountId, amountText, baseAmountText, transactionDate] = useWatch({
    control,
    name: ['account_id', 'amount', 'base_currency_amount', 'transaction_date'],
  });
  const adjust = useMutation(transactionMutations.adjust(relatedQueryKeys));
  const update = useMutation(transactionMutations.updateAdjustment(relatedQueryKeys));
  const account = accounts?.find((moneyAccount) => moneyAccount.id === accountId);
  const {
    data: accountOnDate,
    isFetching: isAccountOnDateFetching,
    isFetchedAfterMount: isAccountOnDateFetchedAfterMount,
  } = useQuery(
    transactionQueries.accountOnDate({
      accountId: account?.id,
      date: readAdjustmentDate({ dateText: transactionDate, today }),
      excludedTransactionId: editedTransactionId,
    }),
  );
  const isBaseAmountShown =
    isBaseAmountAsked ||
    isBaseCurrencyAmountNeeded({ account: accountOnDate ?? account, baseCurrency });
  const balanceHint =
    account === undefined
      ? undefined
      : readBalanceHint({
          account,
          amountText,
          savedAmount: Number(editedPosting?.amount ?? 0),
          currencyMinorUnits,
        });
  const amountMinorUnits = readFieldMinorUnits({
    currencyMinorUnits,
    currency: account?.currency ?? undefined,
    baseCurrency,
  });
  const baseCurrencyHint = readBaseCurrencyHint({
    account: accountOnDate,
    amountText,
    baseCurrency,
    baseMinorUnits,
  });
  const requestError = formState.errors.root?.['server']?.message;

  function forgetAskedBaseAmount() {
    if (isBaseAmountAsked) {
      clearErrors('base_currency_amount');
      setIsBaseAmountAsked(false);
    }
  }

  function closePicker() {
    flushSync(() => {
      setIsPickingAccount(false);
    });
    document.getElementById(accountRowId)?.focus();
  }

  return (
    <>
      <form
        className={styles['transactionForm']}
        hidden={isPickingAccount}
        noValidate
        onSubmit={(event) => {
          void handleSubmit((values) => {
            const saveOptions = {
              onSuccess: onClose,
              onError: (error: Error) => {
                readSaveErrors({
                  error,
                  fields: FORM_FIELDS,
                  fallbackMessage: SAVE_ERROR_MESSAGE,
                }).forEach(({ field, message }) => {
                  if (field === 'base_currency_amount') {
                    setIsBaseAmountAsked(true);
                  }
                  setError(field, { message });
                });
              },
            };
            if (mode.kind === 'edit') {
              update.mutate({ ...values, transaction_id: mode.transaction.id }, saveOptions);
            } else {
              adjust.mutate(values, saveOptions);
            }
          })(event);
        }}
      >
        <FormHeader
          title={mode.kind === 'edit' ? 'Edit adjustment' : NEW_TRANSACTION_TITLE}
          transactionType={transactionType}
          typeChoice={mode.kind === 'create' ? mode.typeChoice : undefined}
          onClose={onClose}
        />
        <AmountField
          action={
            <AmountCalculator
              label="adjustment amount"
              value={amountText}
              currency={account?.currency ?? undefined}
              minorUnits={amountMinorUnits}
              isNegativeAllowed
              onApply={(amount) => {
                setValue('amount', amount, { shouldDirty: true, shouldValidate: true });
              }}
            />
          }
          label="Amount"
          registration={register('amount')}
          isNegativeAllowed
          minorUnits={amountMinorUnits}
          currency={account === undefined ? undefined : readAccountCurrency(account)}
          balanceHint={balanceHint}
          baseCurrencyHint={baseCurrencyHint}
          error={formState.errors.amount?.message}
        />
        {isBaseAmountShown && (
          <BaseCurrencyAmountRow
            action={
              <AmountCalculator
                label={`amount in ${baseCurrency}`}
                value={baseAmountText}
                currency={baseCurrency}
                minorUnits={baseMinorUnits}
                onApply={(amount) => {
                  setValue('base_currency_amount', amount, {
                    shouldDirty: true,
                    shouldValidate: true,
                  });
                }}
              />
            }
            baseCurrency={baseCurrency}
            baseMinorUnits={baseMinorUnits}
            registration={register('base_currency_amount')}
            hint={readEnteredRate({ amountText, referenceText: baseAmountText })}
            error={formState.errors.base_currency_amount?.message}
          />
        )}
        <div className={styles['rows']}>
          <PickerRow
            id={accountRowId}
            label="Account"
            value={account?.name}
            placeholder="Choose an account"
            color={account === undefined ? undefined : readAccountColor(account)}
            note={
              account === undefined
                ? undefined
                : readMoneyAccountNote({ account, currencyMinorUnits })
            }
            error={formState.errors.account_id?.message}
            onOpen={
              mode.kind === 'edit'
                ? undefined
                : () => {
                    setIsPickingAccount(true);
                  }
            }
          />
          <InputRow
            label="Date"
            input={readDateInputProps(
              register('transaction_date', { onChange: forgetAskedBaseAmount }),
            )}
            action={
              <CalendarButton
                label="transaction"
                value={transactionDate}
                max={today}
                onPick={(dateText) => {
                  forgetAskedBaseAmount();
                  setValue('transaction_date', dateText, {
                    shouldDirty: true,
                    shouldValidate: formState.isSubmitted,
                  });
                }}
              />
            }
            error={formState.errors.transaction_date?.message}
          />
        </div>
        <div className={styles['rows']}>
          <InputRow
            label="Comment"
            input={{
              ...register('comment'),
              autoComplete: 'off',
              placeholder: 'Optional',
              maxLength: COMMENT_MAX_LENGTH,
            }}
            error={formState.errors.comment?.message}
          />
        </div>
        {requestError !== undefined && (
          <p className={styles['error']} role="alert">
            {requestError}
          </p>
        )}
        <button
          type="submit"
          className={styles['submit']}
          disabled={
            adjust.isPending ||
            update.isPending ||
            moneyAccounts === undefined ||
            (mode.kind === 'edit' &&
              (accountOnSavedDate === undefined ||
                (isAccountOnDateFetching && !isAccountOnDateFetchedAfterMount)))
          }
        >
          {mode.kind === 'edit' ? 'Save changes' : 'Adjust balance'}
        </button>
      </form>
      {mode.kind === 'create' && isPickingAccount && (
        <EntityPicker
          title="Account"
          searchLabel="Search accounts"
          emptyText="There are no accounts yet."
          items={moneyAccounts?.map((account) =>
            toAccountPickerItem({ account, choices: optionChoices }),
          )}
          selectedId={account?.id}
          create={{ label: 'Create account', renderForm: mode.renderMoneyAccountForm }}
          onSelect={(selectedAccountId) => {
            if (selectedAccountId !== accountId) {
              forgetAskedBaseAmount();
              clearErrors('base_currency_amount');
              setValue('base_currency_amount', '');
            }
            setValue('account_id', selectedAccountId, { shouldValidate: formState.isSubmitted });
            const selectedAccount = accounts?.find(
              (moneyAccount) => moneyAccount.id === selectedAccountId,
            );
            if (selectedAccount !== undefined) {
              const reformattedText = reformatAmountText({
                amountText: getValues('amount'),
                minorUnits: readFieldMinorUnits({
                  currencyMinorUnits,
                  currency: readAccountCurrency(selectedAccount),
                  baseCurrency,
                }),
              });
              setValue('amount', reformattedText, { shouldValidate: formState.isSubmitted });
            }
            closePicker();
          }}
          onBack={closePicker}
        />
      )}
    </>
  );
}
