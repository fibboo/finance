import { useSyncExternalStore } from 'react';

type MediaStore = Readonly<{
  subscribe: (onChange: () => void) => () => void;
  readIsMatched: () => boolean;
}>;

function createMediaStore(query: string): MediaStore {
  function subscribe(onChange: () => void): () => void {
    const media = window.matchMedia(query);
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }

  function readIsMatched(): boolean {
    const isMatched = window.matchMedia(query).matches;
    return isMatched;
  }

  const mediaStore = { subscribe, readIsMatched };
  return mediaStore;
}

export const DESKTOP_MIN_WIDTH = '64rem';
export const WIDE_DESKTOP_MIN_WIDTH = '79.25rem';
export const ENTRY_COLUMN_MIN_WIDTH = '86.75rem';

const DESKTOP_MEDIA = createMediaStore(`(min-width: ${DESKTOP_MIN_WIDTH})`);
const WIDE_DESKTOP_MEDIA = createMediaStore(`(min-width: ${WIDE_DESKTOP_MIN_WIDTH})`);
const ENTRY_COLUMN_MEDIA = createMediaStore(`(min-width: ${ENTRY_COLUMN_MIN_WIDTH})`);

export function useIsDesktop(): boolean {
  const isDesktop = useSyncExternalStore(DESKTOP_MEDIA.subscribe, DESKTOP_MEDIA.readIsMatched);
  return isDesktop;
}

export function useIsWideDesktop(): boolean {
  const isWideDesktop = useSyncExternalStore(
    WIDE_DESKTOP_MEDIA.subscribe,
    WIDE_DESKTOP_MEDIA.readIsMatched,
  );
  return isWideDesktop;
}

export function useHasEntryColumn(): boolean {
  const hasEntryColumn = useSyncExternalStore(
    ENTRY_COLUMN_MEDIA.subscribe,
    ENTRY_COLUMN_MEDIA.readIsMatched,
  );
  return hasEntryColumn;
}
