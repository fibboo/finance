import { useState } from 'react';

function readDisplayedTypeIds({
  displayedTypeIds,
  serverTypeIds,
}: Readonly<{
  displayedTypeIds: readonly string[];
  serverTypeIds: readonly string[];
}>): readonly string[] {
  const keptTypeIds = displayedTypeIds.filter((typeId) => serverTypeIds.includes(typeId));
  const nextTypeIds = [
    ...keptTypeIds,
    ...serverTypeIds.filter((typeId) => !keptTypeIds.includes(typeId)),
  ];
  return nextTypeIds;
}

export function useDisplayedTypeIds(serverTypeIds: readonly string[]): readonly string[] {
  const [displayedTypeIds, setDisplayedTypeIds] = useState<readonly string[]>([]);
  const nextDisplayedTypeIds = readDisplayedTypeIds({ displayedTypeIds, serverTypeIds });
  if (nextDisplayedTypeIds.join() !== displayedTypeIds.join()) {
    setDisplayedTypeIds(nextDisplayedTypeIds);
  }

  return nextDisplayedTypeIds;
}
