import { queryOptions } from '@tanstack/react-query';

import { apiClient, readData } from '@/lib/api-client';
import type { components } from '@/lib/api-schema';
import type { CurrencyMinorUnits } from '@/lib/format-money';

type AccountingDictionaries = components['schemas']['AccountingDictionaries'];
type UserDictionaries = components['schemas']['UserDictionaries'];

async function fetchAccountingDictionaries(): Promise<AccountingDictionaries> {
  const dictionaries = readData(await apiClient.GET('/dictionaries/accounting'));
  return dictionaries;
}

async function fetchUserDictionaries(): Promise<UserDictionaries> {
  const dictionaries = readData(await apiClient.GET('/dictionaries/user'));
  return dictionaries;
}

function readCurrencyMinorUnits(dictionaries: AccountingDictionaries): CurrencyMinorUnits {
  const currencyMinorUnits = Object.fromEntries(
    dictionaries.currencies.map((currency) => [currency.key, currency.minor_units]),
  );
  return currencyMinorUnits;
}

function accountingDictionariesOptions() {
  return queryOptions({
    queryKey: ['dictionaries', 'accounting'],
    queryFn: fetchAccountingDictionaries,
    staleTime: 'static',
    refetchInterval: false,
  });
}

export const dictionaryQueries = {
  accounting() {
    return accountingDictionariesOptions();
  },
  currencyMinorUnits() {
    return queryOptions({ ...accountingDictionariesOptions(), select: readCurrencyMinorUnits });
  },
  user() {
    return queryOptions({
      queryKey: ['dictionaries', 'user'],
      queryFn: fetchUserDictionaries,
      staleTime: 'static',
      refetchInterval: false,
    });
  },
};
