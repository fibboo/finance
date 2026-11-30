import { useQuery } from '@tanstack/react-query';

import { accountQueries } from '@/features/accounts/api/account-queries';
import { locationQueries } from '@/features/locations/api/location-queries';
import type { ImportMatchChoices } from '@/features/transaction-imports/components/entity-groups';
import type { ImportEntityOption } from '@/features/transaction-imports/components/entity-decision';
import { isMoneyAccountKind, MONEY_ACCOUNT_KINDS } from '@/lib/account-kinds';
import {
  joinAccountOptionLabels,
  readAccountMetaText,
  readAccountOptionMetadata,
} from '@/lib/account-option-metadata';
import type { components } from '@/lib/api-schema';

import { useAccountOptionChoices } from '@/app/use-account-option-choices';

type AccountingDictionaries = components['schemas']['AccountingDictionaries'];

export function useImportMatchChoices(dictionaries: AccountingDictionaries) {
  const accounts = useQuery(
    accountQueries.allPages({
      kinds: [...MONEY_ACCOUNT_KINDS, 'EXPENSE', 'INCOME'],
      statuses: ['ACTIVE'],
    }),
  );
  const locations = useQuery(locationQueries.allPages({ statuses: ['ACTIVE'] }));
  const accountChoices = useAccountOptionChoices({
    dictionaries,
    isEnabled: true,
    hasCategories: true,
    isFailureThrown: false,
  });
  const options: ImportEntityOption[] = [];
  for (const account of accounts.data ?? []) {
    const kind = isMoneyAccountKind(account.kind)
      ? 'MONEY_ACCOUNT'
      : account.kind === 'EXPENSE'
        ? 'CATEGORY'
        : 'INCOME_SOURCE';
    const metadata = readAccountOptionMetadata({ account, choices: accountChoices });
    options.push({
      id: account.id,
      name: account.name,
      color: undefined,
      note:
        kind === 'INCOME_SOURCE'
          ? readAccountMetaText({ account, choices: accountChoices })
          : joinAccountOptionLabels([
              metadata.type,
              metadata.isHighlighted ? undefined : metadata.detail,
            ]),
      highlightedNote: metadata.isHighlighted ? metadata.detail : undefined,
      kind,
      currency: kind === 'MONEY_ACCOUNT' ? account.currency : null,
    });
  }
  for (const location of locations.data ?? []) {
    options.push({
      id: location.id,
      name: location.name,
      color: undefined,
      note: '',
      kind: 'LOCATION',
      currency: null,
    });
  }
  const choices: ImportMatchChoices = {
    options,
    moneyAccountTypes: accountChoices.moneyAccountTypes ?? [],
    expenseCategoryTypes: accountChoices.expenseCategoryTypes ?? [],
    kinds: dictionaries.import_entity_kinds ?? [],
    issues: dictionaries.import_match_issues ?? [],
    purposes: dictionaries.category_purposes ?? [],
  };
  return { choices, accounts, locations };
}
