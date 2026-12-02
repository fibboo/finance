import type { components } from '@/lib/api-schema';

import type { Classification } from '../api/classification-queries';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

export type AccountGroup = Readonly<{
  typeId: string;
  name: string;
  typeBalance: Readonly<AccountTypeBalance> | undefined;
  accounts: readonly Account[];
  isOpen: boolean;
}>;

export function readAccountGroups({
  accounts,
  typeIds,
  typeBalances,
  classifications,
  collapsedTypeIds,
}: Readonly<{
  accounts: readonly Account[];
  typeIds: readonly string[];
  typeBalances: readonly AccountTypeBalance[];
  classifications: readonly Classification[];
  collapsedTypeIds: readonly string[];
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
      isOpen: !collapsedTypeIds.includes(typeId),
    };
    return [accountGroup];
  });
  return accountGroups;
}

export function readNearestOpenGroup({
  groups,
  typeId,
}: Readonly<{ groups: readonly AccountGroup[]; typeId: string }>): AccountGroup | undefined {
  const groupIndex = groups.findIndex((group) => group.typeId === typeId);
  const nearestOpenGroup = groups
    .map((group, index) => ({
      group,
      distance: Math.abs(index - groupIndex),
      isNext: index > groupIndex,
    }))
    .filter(({ group }) => group.isOpen && group.typeId !== typeId)
    .sort((first, second) =>
      first.distance === second.distance
        ? Number(second.isNext) - Number(first.isNext)
        : first.distance - second.distance,
    )[0]?.group;
  return nearestOpenGroup;
}
