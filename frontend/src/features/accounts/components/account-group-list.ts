import type { components } from '@/lib/api-schema';

import type { Classification } from '../api/classification-queries';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

export type AccountGroup = Readonly<{
  typeId: string;
  name: string;
  typeBalance: Readonly<AccountTypeBalance> | undefined;
  accounts: readonly Account[];
}>;

export function readAccountGroups({
  accounts,
  typeIds,
  typeBalances,
  classifications,
}: Readonly<{
  accounts: readonly Account[];
  typeIds: readonly string[];
  typeBalances: readonly AccountTypeBalance[];
  classifications: readonly Classification[];
}>): readonly AccountGroup[] {
  const accountTypeIds = accounts.flatMap((account) => {
    const typeId = account.classification_id ?? undefined;
    return typeId === undefined ? [] : [typeId];
  });
  const groupTypeIds = [...new Set([...typeIds, ...accountTypeIds])];
  const accountGroups = groupTypeIds.flatMap((typeId) => {
    const groupAccounts = accounts.filter((account) => account.classification_id === typeId);
    const name = classifications.find((classification) => classification.id === typeId)?.name;
    if (groupAccounts.length === 0 || name === undefined) {
      return [];
    }

    const accountGroup = {
      typeId,
      name,
      typeBalance: typeBalances.find((typeBalance) => typeBalance.classification_id === typeId),
      accounts: groupAccounts,
    };
    return [accountGroup];
  });
  return accountGroups;
}
