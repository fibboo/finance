import { useState, useSyncExternalStore } from 'react';
import { z } from 'zod';

type SelectedAccount = Readonly<{ id: string; typeId: string | undefined }>;

type GroupReveal = Readonly<{
  accountId: string | undefined;
  accountTypeId: string | undefined;
  typeId: string | undefined;
}>;

type AccountGroupCollapse = Readonly<{
  collapsedTypeIds: readonly string[];
  collapse: (typeId: string) => void;
  expand: (typeId: string) => void;
}>;

const collapsedTypeIdsSchema = z.array(z.uuid());
const collapseListeners = new Set<() => void>();
const unstoredValues = new Map<string, string>();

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

  const storageKey = readStorageKey(userId);
  try {
    const storedValue = unstoredValues.get(storageKey) ?? localStorage.getItem(storageKey);
    return storedValue;
  } catch {
    const unstoredValue = unstoredValues.get(storageKey) ?? null;
    return unstoredValue;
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
  const storageKey = readStorageKey(userId);
  const value = JSON.stringify(typeIds);
  try {
    localStorage.setItem(storageKey, value);
    unstoredValues.delete(storageKey);
  } catch {
    unstoredValues.set(storageKey, value);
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
  const [reveal, setReveal] = useState<GroupReveal>({
    accountId: undefined,
    accountTypeId: undefined,
    typeId: undefined,
  });
  if (
    selectedAccount?.id !== reveal.accountId ||
    selectedAccount?.typeId !== reveal.accountTypeId
  ) {
    const selectedTypeId = selectedAccount?.typeId;
    setReveal({
      accountId: selectedAccount?.id,
      accountTypeId: selectedTypeId,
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
