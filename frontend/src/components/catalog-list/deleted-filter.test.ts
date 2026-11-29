import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';

import {
  readIsDeletedShown,
  storeIsDeletedShown,
  useStoredIsDeletedShown,
  writeIsDeletedShown,
} from './deleted-filter';

test('takes the stored value when the URL has no deleted param', () => {
  // act
  const isShownByStoredOn = readIsDeletedShown({
    searchParams: new URLSearchParams(),
    isStoredDeletedShown: true,
  });
  const isShownByStoredOff = readIsDeletedShown({
    searchParams: new URLSearchParams(),
    isStoredDeletedShown: false,
  });

  // assert
  expect(isShownByStoredOn).toBe(true);
  expect(isShownByStoredOff).toBe(false);
});

test('takes the deleted param over the stored value', () => {
  // act
  const isShownByOn = readIsDeletedShown({
    searchParams: new URLSearchParams('deleted=on'),
    isStoredDeletedShown: false,
  });
  const isShownByOff = readIsDeletedShown({
    searchParams: new URLSearchParams('deleted=off'),
    isStoredDeletedShown: true,
  });

  // assert
  expect(isShownByOn).toBe(true);
  expect(isShownByOff).toBe(false);
});

test('takes the stored value when the deleted param is not one it knows', () => {
  // act
  const isDeletedShown = readIsDeletedShown({
    searchParams: new URLSearchParams('deleted=hidden'),
    isStoredDeletedShown: false,
  });

  // assert
  expect(isDeletedShown).toBe(false);
});

test('writes on to the URL when Deleted is turned on', () => {
  // act
  const searchParams = writeIsDeletedShown({
    searchParams: new URLSearchParams('search=spar'),
    isDeletedShown: true,
    isStoredDeletedShown: false,
  });

  // assert
  expect(searchParams.toString()).toBe('search=spar&deleted=on');
});

test('writes off to the URL when Deleted is turned off over a stored on', () => {
  // act
  const searchParams = writeIsDeletedShown({
    searchParams: new URLSearchParams('deleted=on'),
    isDeletedShown: false,
    isStoredDeletedShown: true,
  });

  // assert
  expect(searchParams.get('deleted')).toBe('off');
});

test('drops the deleted param when Deleted is turned off over a stored off', () => {
  // act
  const searchParams = writeIsDeletedShown({
    searchParams: new URLSearchParams('deleted=on'),
    isDeletedShown: false,
    isStoredDeletedShown: false,
  });

  // assert
  expect(searchParams.has('deleted')).toBe(false);
});

test('reads the stored value of the page only and follows what is stored later', () => {
  // arrange
  localStorage.setItem('deleted-only:locations', 'on');
  const { result: locations } = renderHook(() => useStoredIsDeletedShown('locations'));
  const { result: categories } = renderHook(() => useStoredIsDeletedShown('categories'));
  expect(locations.current).toBe(true);
  expect(categories.current).toBe(false);

  // act
  act(() => {
    storeIsDeletedShown({ page: 'locations', isDeletedShown: false });
  });

  // assert
  expect(locations.current).toBe(false);
  expect(localStorage.getItem('deleted-only:locations')).toBe('off');
  expect(localStorage.getItem('deleted-only:categories')).toBeNull();
});

test('shows active entries when the stored value is not one it knows', () => {
  // arrange
  localStorage.setItem('deleted-only:locations', 'shown');

  // act
  const { result } = renderHook(() => useStoredIsDeletedShown('locations'));

  // assert
  expect(result.current).toBe(false);
});

test('ignores a choice stored under the key of the list that added deleted entries to the active ones', () => {
  // arrange
  localStorage.setItem('deleted:locations', 'on');

  // act
  const { result } = renderHook(() => useStoredIsDeletedShown('locations'));

  // assert
  expect(result.current).toBe(false);
});

test('shows active entries and stores nothing when the browser blocks storage', () => {
  // arrange
  vi.stubGlobal('localStorage', {
    getItem: () => {
      throw new DOMException('Storage is blocked.', 'SecurityError');
    },
    setItem: () => {
      throw new DOMException('Storage is blocked.', 'SecurityError');
    },
  });
  const { result } = renderHook(() => useStoredIsDeletedShown('locations'));

  // act
  act(() => {
    storeIsDeletedShown({ page: 'locations', isDeletedShown: true });
  });

  // assert
  expect(result.current).toBe(false);
});
