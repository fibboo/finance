import type { EntityPickerItem } from '@/components/entity-picker/entity-picker';
import type { AccountOptionChoices } from '@/lib/account-option-metadata';
import type { components } from '@/lib/api-schema';
import { readAmountNumber } from '@/lib/amount-input';
import {
  type CurrencyMinorUnits,
  formatMoney,
  formatRate,
  formatRateEquation,
  readMinorUnits,
} from '@/lib/format-money';

import type { MovementTransactionType } from '../api/new-transaction';
import { readAccountCurrency } from '../schemas/transaction-form';
import { toAccountPickerItem } from './account-picker-item';
import { readRateText } from './transaction-view';

type Account = components['schemas']['Account'];
type Location = components['schemas']['Location'];
type PickerCopy = Readonly<{
  title: string;
  placeholder: string;
  searchLabel: string;
  emptyText: string;
}>;
type MovementPicker = Readonly<{
  title: string;
  searchLabel: string;
  emptyText: string;
  selectedId: string | undefined;
  items: readonly EntityPickerItem[] | undefined;
}>;
type FieldTargets = Readonly<Partial<Record<MovementFormField, MovementFormField>>>;

export type MovementPickerField = 'from_account_id' | 'to_account_id' | 'location_id';
export type MovementFormField = (typeof MOVEMENT_FORM_FIELDS)[number];

export const MOVEMENT_FORM_FIELDS = [
  'from_account_id',
  'to_account_id',
  'location_id',
  'source_amount',
  'source_currency',
  'destination_amount',
  'destination_currency',
  'base_currency_amount',
  'income_period',
  'transaction_date',
  'comment',
] as const;

const MONEY_ACCOUNT_COPY = {
  searchLabel: 'Search accounts',
  emptyText: 'There are no accounts yet.',
  placeholder: 'Choose an account',
};

export const LOCATION_COPY = {
  title: 'Location',
  placeholder: 'Choose a location',
  searchLabel: 'Search locations',
  emptyText: 'There are no locations yet.',
} satisfies PickerCopy;

export const MOVEMENT_COPY = {
  EXPENSE: {
    amountLabel: 'Amount',
    editTitle: 'Edit expense',
    submitLabel: 'Add expense',
    saveError: "Couldn't save the expense. Please try again.",
    from: { ...MONEY_ACCOUNT_COPY, title: 'From' },
    to: {
      title: 'Category',
      placeholder: 'Choose a category',
      searchLabel: 'Search categories',
      emptyText: 'There are no categories yet.',
    },
  },
  INCOME: {
    amountLabel: 'Amount received',
    editTitle: 'Edit income',
    submitLabel: 'Add income',
    saveError: "Couldn't save the income. Please try again.",
    from: {
      title: 'Source',
      placeholder: 'Choose a source',
      searchLabel: 'Search income sources',
      emptyText: 'There are no income sources yet.',
    },
    to: { ...MONEY_ACCOUNT_COPY, title: 'To' },
  },
  TRANSFER: {
    amountLabel: 'Amount sent',
    editTitle: 'Edit transfer',
    submitLabel: 'Add transfer',
    saveError: "Couldn't save the transfer. Please try again.",
    from: { ...MONEY_ACCOUNT_COPY, title: 'From' },
    to: { ...MONEY_ACCOUNT_COPY, title: 'To' },
  },
} satisfies Record<
  MovementTransactionType,
  Readonly<{
    amountLabel: string;
    editTitle: string;
    submitLabel: string;
    saveError: string;
    from: PickerCopy;
    to: PickerCopy;
  }>
>;

export const HIDDEN_FIELD_TARGETS: Readonly<
  Record<MovementTransactionType, Readonly<{ always: FieldTargets; extra: FieldTargets }>>
> = {
  EXPENSE: {
    always: { source_currency: 'from_account_id' },
    extra: { destination_amount: 'source_amount', destination_currency: 'from_account_id' },
  },
  INCOME: {
    always: { destination_currency: 'to_account_id' },
    extra: { source_amount: 'destination_amount', source_currency: 'to_account_id' },
  },
  TRANSFER: {
    always: { source_currency: 'from_account_id', destination_currency: 'to_account_id' },
    extra: { destination_amount: 'source_amount' },
  },
};

export function readMovementCurrencies({
  transactionType,
  fromAccount,
  toAccount,
  isPaidInAnotherCurrency,
  paidCurrency,
  baseCurrency,
}: Readonly<{
  transactionType: MovementTransactionType;
  fromAccount: Readonly<Account> | undefined;
  toAccount: Readonly<Account> | undefined;
  isPaidInAnotherCurrency: boolean;
  paidCurrency: string;
  baseCurrency: string;
}>) {
  const source =
    fromAccount === undefined || transactionType === 'INCOME'
      ? undefined
      : readAccountCurrency(fromAccount);
  const destination =
    toAccount === undefined || transactionType === 'EXPENSE'
      ? undefined
      : readAccountCurrency(toAccount);
  const movementCurrencies = {
    source,
    destination,
    isDestinationAmountAsked:
      transactionType === 'TRANSFER' &&
      source !== undefined &&
      destination !== undefined &&
      source !== destination &&
      destination !== baseCurrency,
    isBaseCurrencyAmountAsked:
      transactionType === 'INCOME' &&
      destination !== undefined &&
      destination !== baseCurrency &&
      (isPaidInAnotherCurrency ? paidCurrency : destination) !== baseCurrency,
  };
  return movementCurrencies;
}

export function readFieldMinorUnits({
  currencyMinorUnits,
  currency,
  baseCurrency,
}: Readonly<{
  currencyMinorUnits: CurrencyMinorUnits;
  currency: string | undefined;
  baseCurrency: string;
}>): number {
  const minorUnits = readMinorUnits({
    currencyMinorUnits,
    currency: currency === undefined || currency === '' ? baseCurrency : currency,
  });
  return minorUnits;
}

export type BaseCurrencyHint = Readonly<{ amount: string; rate: string }>;

export function readBaseCurrencyHint({
  account,
  amountText,
  baseCurrency,
  baseMinorUnits,
}: Readonly<{
  account: Readonly<Account> | undefined;
  amountText: string;
  baseCurrency: string;
  baseMinorUnits: number;
}>): BaseCurrencyHint | undefined {
  const amount = readAmountNumber(amountText);
  const rate = Number(account?.base_currency_rate);
  const hint =
    account === undefined ||
    amount === undefined ||
    amount === 0 ||
    readAccountCurrency(account) === baseCurrency ||
    rate <= 0
      ? undefined
      : {
          amount: formatMoney({
            amount: amount / rate,
            currency: baseCurrency,
            minorUnits: baseMinorUnits,
          }),
          rate: formatRate(rate),
        };
  return hint;
}

export function readEnteredRate({
  amountText,
  referenceText,
}: Readonly<{
  amountText: string;
  referenceText: string;
}>): string | undefined {
  const amount = Number(readAmountNumber(amountText));
  const referenceAmount = Number(readAmountNumber(referenceText));
  const rate = readRateText({ amount, referenceAmount });
  const hint = rate === undefined ? undefined : `rate ${rate}`;
  return hint;
}

export function readExchangeRateEquation({
  amountText,
  currency,
  referenceText,
  referenceCurrency,
}: Readonly<{
  amountText: string;
  currency: string | undefined;
  referenceText: string;
  referenceCurrency: string | undefined;
}>): string | undefined {
  const ratio = Math.abs(
    Number(readAmountNumber(amountText)) / Number(readAmountNumber(referenceText)),
  );
  if (
    currency === undefined ||
    referenceCurrency === undefined ||
    currency === '' ||
    currency === referenceCurrency ||
    !Number.isFinite(ratio) ||
    ratio === 0
  ) {
    return undefined;
  }

  const equation =
    ratio >= 1
      ? formatRateEquation({ unitCurrency: referenceCurrency, rate: ratio, rateCurrency: currency })
      : formatRateEquation({
          unitCurrency: currency,
          rate: 1 / ratio,
          rateCurrency: referenceCurrency,
        });
  return equation;
}

export function readMovementPickers({
  transactionType,
  fromAccounts,
  toAccounts,
  locations,
  optionChoices,
  fromAccountId,
  toAccountId,
  locationId,
}: Readonly<{
  transactionType: MovementTransactionType;
  fromAccounts: readonly Account[] | undefined;
  toAccounts: readonly Account[] | undefined;
  locations: readonly Location[] | undefined;
  optionChoices: AccountOptionChoices;
  fromAccountId: string;
  toAccountId: string;
  locationId: string;
}>): Readonly<Record<MovementPickerField, MovementPicker>> {
  const isTransfer = transactionType === 'TRANSFER';
  const copy = MOVEMENT_COPY[transactionType];
  const pickers = {
    from_account_id: {
      title: copy.from.title,
      searchLabel: copy.from.searchLabel,
      emptyText: copy.from.emptyText,
      selectedId: fromAccounts?.find((account) => account.id === fromAccountId)?.id,
      items: fromAccounts
        ?.filter((account) => !isTransfer || account.id !== toAccountId)
        .map((account) => toAccountPickerItem({ account, choices: optionChoices })),
    },
    to_account_id: {
      title: copy.to.title,
      searchLabel: copy.to.searchLabel,
      emptyText: copy.to.emptyText,
      selectedId: toAccounts?.find((account) => account.id === toAccountId)?.id,
      items: toAccounts
        ?.filter((account) => !isTransfer || account.id !== fromAccountId)
        .map((account) => toAccountPickerItem({ account, choices: optionChoices })),
    },
    location_id: {
      title: LOCATION_COPY.title,
      searchLabel: LOCATION_COPY.searchLabel,
      emptyText: LOCATION_COPY.emptyText,
      selectedId: locations?.find((place) => place.id === locationId)?.id,
      items: locations?.map((place) => ({
        id: place.id,
        name: place.name,
        color: undefined,
        note: '',
      })),
    },
  };
  return pickers;
}
