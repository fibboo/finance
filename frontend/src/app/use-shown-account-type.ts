import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import {
  readSelectedAccountTypeId,
  readTypeAccountId,
  SELECTED_ACCOUNT_TYPE_PARAM,
} from '@/features/accounts/api/selected-account-type';
import {
  readSelectedTransactionId,
  SELECTED_TRANSACTION_PARAM,
} from '@/features/transactions/api/selected-transaction';
import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import { readFirstMoneyAccountId } from '@/features/transactions/components/transaction-view';
import type { components } from '@/lib/api-schema';

type Transaction = components['schemas']['Transaction'];

export type ShownAccountType = Readonly<{
  chosenTypeId: string | undefined;
  defaultTypeId: string | undefined;
  isDefaultTypePending: boolean;
  typeAccountId: string | undefined;
}>;

type ShownAccountTypeOptions = Readonly<{
  defaultTransactionId: string | undefined;
  isDefaultTransactionPending: boolean;
  typeIds: readonly string[] | undefined;
}>;

function readChosenTypeId({
  searchParams,
  typeIds,
}: Readonly<{
  searchParams: URLSearchParams;
  typeIds: readonly string[] | undefined;
}>): string | undefined {
  const keys = [...searchParams.keys()];
  const typeId = readSelectedAccountTypeId(searchParams);
  const isChosenAfterTransaction =
    readSelectedTransactionId(searchParams) === undefined ||
    keys.indexOf(SELECTED_ACCOUNT_TYPE_PARAM) > keys.indexOf(SELECTED_TRANSACTION_PARAM);
  const isRemoved = typeId !== undefined && typeIds !== undefined && !typeIds.includes(typeId);
  const chosenTypeId = isChosenAfterTransaction && !isRemoved ? typeId : undefined;
  return chosenTypeId;
}

function readTransactionTypeId(transaction: Readonly<Transaction>): string | undefined {
  const moneyAccountId = readFirstMoneyAccountId(transaction);
  const typeId =
    transaction.postings.find((posting) => posting.account.id === moneyAccountId)?.account
      .classification_id ?? undefined;
  return typeId;
}

export function useShownAccountType({
  defaultTransactionId,
  isDefaultTransactionPending,
  typeIds,
}: ShownAccountTypeOptions): ShownAccountType {
  const [searchParams] = useSearchParams();
  const shownTransactionId = readSelectedTransactionId(searchParams) ?? defaultTransactionId;
  const { data: shownTransaction } = useQuery({
    ...transactionQueries.detail(shownTransactionId ?? ''),
    enabled: false,
    placeholderData: keepPreviousData,
  });
  const transactionTypeId =
    shownTransaction === undefined ? undefined : readTransactionTypeId(shownTransaction);
  const [lastTransactionTypeId, setLastTransactionTypeId] = useState(transactionTypeId);
  if (transactionTypeId !== undefined && transactionTypeId !== lastTransactionTypeId) {
    setLastTransactionTypeId(transactionTypeId);
  }

  const isShownTransactionPending =
    (shownTransactionId === undefined && isDefaultTransactionPending) ||
    (shownTransactionId !== undefined && shownTransaction === undefined);
  const accountTypeId = shownTransaction === undefined ? lastTransactionTypeId : transactionTypeId;
  const firstTypeId = isShownTransactionPending ? undefined : typeIds?.[0];
  const defaultTypeId =
    accountTypeId !== undefined && typeIds?.includes(accountTypeId) === true
      ? accountTypeId
      : firstTypeId;
  const chosenTypeId = readChosenTypeId({ searchParams, typeIds });
  const shownAccountType = {
    chosenTypeId,
    defaultTypeId,
    isDefaultTypePending:
      defaultTypeId === undefined && (isShownTransactionPending || typeIds === undefined),
    typeAccountId: chosenTypeId === undefined ? undefined : readTypeAccountId(searchParams),
  };
  return shownAccountType;
}
