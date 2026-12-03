import { type RefObject, useEffect, useEffectEvent, useState, useSyncExternalStore } from 'react';
import { useLocation, useMatches } from 'react-router';
import { z } from 'zod';

import { useOutsideClick } from '@/hooks/use-outside-click';

export type MenuState = 'full' | 'collapsed' | 'collapsedByWidth' | 'openOverPage';

const menuFormSchema = z.enum(['full', 'collapsed']);

type MenuForm = z.infer<typeof menuFormSchema>;

const STORAGE_KEY = 'menu';

const fullMenuCollapseRangeSchema = z.object({ from: z.string(), to: z.string() });

const fullMenuCollapseRangesSchema = z.object({
  fullMenuCollapseRanges: z.array(fullMenuCollapseRangeSchema),
});

export type FullMenuCollapseRange = Readonly<z.infer<typeof fullMenuCollapseRangeSchema>>;

type UseMenuCollapseParams = Readonly<{
  menuToggleRef: RefObject<HTMLButtonElement | null>;
  readIsInside: (target: Node) => boolean;
}>;

type MenuCollapse = Readonly<{
  menuState: MenuState;
  toggleMenu: () => void;
  closeMenuOverPage: () => void;
}>;

export function readIsMenuCollapsed(menuState: MenuState): boolean {
  const isMenuCollapsed = menuState === 'collapsed' || menuState === 'collapsedByWidth';
  return isMenuCollapsed;
}

function readFullMenuCollapseRanges(handle: unknown): readonly FullMenuCollapseRange[] | undefined {
  const parsedHandle = fullMenuCollapseRangesSchema.safeParse(handle);
  const fullMenuCollapseRanges = parsedHandle.success
    ? parsedHandle.data.fullMenuCollapseRanges
    : undefined;
  return fullMenuCollapseRanges;
}

function readCollapseQuery(
  fullMenuCollapseRanges: readonly FullMenuCollapseRange[] | undefined,
): string | undefined {
  const collapseQuery =
    fullMenuCollapseRanges === undefined || fullMenuCollapseRanges.length === 0
      ? undefined
      : fullMenuCollapseRanges
          .map(({ from, to }) => `(min-width: ${from}) and (max-width: calc(${to} - 0.001rem))`)
          .join(', ');
  return collapseQuery;
}

function readStoredMenuForm(): MenuForm {
  try {
    const storedMenuForm = menuFormSchema.safeParse(localStorage.getItem(STORAGE_KEY));
    const menuForm = storedMenuForm.success ? storedMenuForm.data : 'full';

    return menuForm;
  } catch {
    return 'full';
  }
}

function storeMenuForm(menuForm: MenuForm): void {
  try {
    localStorage.setItem(STORAGE_KEY, menuForm);
  } catch {
    return;
  }
}

function useIsMatched(query: string | undefined): boolean {
  function subscribe(onChange: () => void): () => void {
    if (query === undefined) {
      return () => undefined;
    }

    const media = window.matchMedia(query);
    media.addEventListener('change', onChange);
    return () => {
      media.removeEventListener('change', onChange);
    };
  }

  function readIsMatched(): boolean {
    const isMatched = query !== undefined && window.matchMedia(query).matches;
    return isMatched;
  }

  const isMatched = useSyncExternalStore(subscribe, readIsMatched);
  return isMatched;
}

export function useMenuCollapse({
  menuToggleRef,
  readIsInside,
}: UseMenuCollapseParams): MenuCollapse {
  const { pathname } = useLocation();
  const fullMenuCollapseRanges = useMatches()
    .map((match) => readFullMenuCollapseRanges(match.handle))
    .findLast((ranges) => ranges !== undefined);
  const isCollapsedByWidth = useIsMatched(readCollapseQuery(fullMenuCollapseRanges));
  const [menuForm, setMenuForm] = useState(readStoredMenuForm);
  const [isOpenOverPage, setIsOpenOverPage] = useState(false);
  const [lastPage, setLastPage] = useState({ pathname, isCollapsedByWidth });
  if (lastPage.pathname !== pathname || lastPage.isCollapsedByWidth !== isCollapsedByWidth) {
    setLastPage({ pathname, isCollapsedByWidth });
    setIsOpenOverPage(false);
  }
  const isMenuOpenOverPage = isCollapsedByWidth && isOpenOverPage;
  const readIsFocusInside = useEffectEvent((): boolean => {
    const focusedElement = document.activeElement;
    const isFocusInside = focusedElement !== null && readIsInside(focusedElement);
    return isFocusInside;
  });

  function closeMenuOverPage() {
    setIsOpenOverPage(false);
  }

  function toggleMenu() {
    if (isCollapsedByWidth) {
      setIsOpenOverPage(!isMenuOpenOverPage);
      return;
    }

    const toggledMenuForm = menuForm === 'full' ? 'collapsed' : 'full';
    setMenuForm(toggledMenuForm);
    storeMenuForm(toggledMenuForm);
  }

  useEffect(() => {
    if (!isMenuOpenOverPage) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        const isFocusInside = readIsFocusInside();
        setIsOpenOverPage(false);
        if (isFocusInside) {
          menuToggleRef.current?.focus();
        }
      }
    }

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMenuOpenOverPage, menuToggleRef]);

  useOutsideClick({
    isActive: isMenuOpenOverPage,
    readIsInside,
    onOutsideClick: closeMenuOverPage,
  });

  let menuState: MenuState = menuForm;
  if (isCollapsedByWidth) {
    menuState = isMenuOpenOverPage ? 'openOverPage' : 'collapsedByWidth';
  }

  return { menuState, toggleMenu, closeMenuOverPage };
}
