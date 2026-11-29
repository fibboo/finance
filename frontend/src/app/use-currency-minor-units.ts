import { useQuery } from '@tanstack/react-query';

import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import type { CurrencyMinorUnits } from '@/lib/format-money';

export function useCurrencyMinorUnits(): CurrencyMinorUnits | undefined {
  const { data: currencyMinorUnits } = useQuery(dictionaryQueries.currencyMinorUnits());
  return currencyMinorUnits;
}
