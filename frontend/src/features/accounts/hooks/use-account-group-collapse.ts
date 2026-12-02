import { useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

type SelectedAccount = Readonly<{ id: string; typeId: string | undefined }>;

type GroupReveal = Readonly<{ accountId: string | undefined; typeId: string | undefined }>;

type AccountGroupCollapse = Readonly<{
  collapsedTypeIds: readonly string[];
  collapse: (typeId: string) => void;
  expand: (typeId: string) => void;
}>;

const collapsedTypeIdsSchema = z.array(z.uuid());
const collapseListeners = new Set<() => void>();

function readStorageKey(userId: string): string {
  const storageKey = `collapsed-account-types:${userId}`;
  return storageKey;
}

function subscribe(listener: () => void): () => void {
  collapseListeners.add(listener);
  window.addEventListener('storage', listener);

  return () => {
    collapseListeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

function readStoredValue(userId: string | undefined): string | null {
  if (userId === undefined) {
    return null;
  }

  try {
    const storedValue = localStorage.getItem(readStorageKey(userId));
    return storedValue;
  } catch {
    return null;
  }
}

function readStoredTypeIds(storedValue: string | null): readonly string[] {
  if (storedValue === null) {
    return [];
  }

  try {
    const parsedTypeIds = collapsedTypeIdsSchema.safeParse(JSON.parse(storedValue));
    const storedTypeIds = parsedTypeIds.success ? parsedTypeIds.data : [];
    return storedTypeIds;
  } catch {
    return [];
  }
}

function storeTypeIds({
  userId,
  typeIds,
}: Readonly<{ userId: string; typeIds: readonly string[] }>): void {
  try {
    localStorage.setItem(readStorageKey(userId), JSON.stringify(typeIds));
  } catch {
    return;
  }

  collapseListeners.forEach((listener) => {
    listener();
  });
}

export function useAccountGroupCollapse({
  userId,
  typeIds,
  selectedAccount,
}: Readonly<{
  userId: string | undefined;
  typeIds: readonly string[] | undefined;
  selectedAccount: SelectedAccount | undefined;
}>): AccountGroupCollapse {
  const storedValue = useSyncExternalStore(subscribe, () => readStoredValue(userId));
  const storedTypeIds = readStoredTypeIds(storedValue).filter(
    (typeId) => typeIds === undefined || typeIds.includes(typeId),
  );
  const [reveal, setReveal] = useState<GroupReveal>({ accountId: undefined, typeId: undefined });
  if (selectedAccount?.id !== reveal.accountId) {
    const selectedTypeId = selectedAccount?.typeId;
    setReveal({
      accountId: selectedAccount?.id,
      typeId:
        selectedTypeId !== undefined && storedTypeIds.includes(selectedTypeId)
          ? selectedTypeId
          : reveal.typeId,
    });
  }

  const collapsedTypeIds = storedTypeIds.filter((typeId) => typeId !== reveal.typeId);

  function collapse(typeId: string) {
    if (reveal.typeId === typeId) {
      setReveal({ ...reveal, typeId: undefined });
    }

    if (userId !== undefined) {
      storeTypeIds({ userId, typeIds: [...new Set([...storedTypeIds, typeId])] });
    }
  }

  function expand(typeId: string) {
    if (userId !== undefined) {
      storeTypeIds({
        userId,
        typeIds: storedTypeIds.filter((storedTypeId) => storedTypeId !== typeId),
      });
    }
  }

  return { collapsedTypeIds, collapse, expand };
}
