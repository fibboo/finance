import { useQuery } from '@tanstack/react-query';

import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import type { CurrencyMinorUnitsLoad } from '@/lib/format-money';

export function useCurrencyMinorUnits(): CurrencyMinorUnitsLoad {
  const {
    data: currencyMinorUnits,
    isError,
    refetch,
  } = useQuery(dictionaryQueries.currencyMinorUnits());
  const currencyMinorUnitsLoad: CurrencyMinorUnitsLoad =
    currencyMinorUnits !== undefined
      ? { status: 'success', currencyMinorUnits }
      : isError
        ? {
            status: 'error',
            retry: () => {
              void refetch();
            },
          }
        : { status: 'pending' };
  return currencyMinorUnitsLoad;
}
