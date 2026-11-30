import {
  type ReactNode,
  type Ref,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
} from 'react';

import { useIsDesktop } from '@/hooks/use-is-desktop';
import { useOutsideClick } from '@/hooks/use-outside-click';
import { useSheetDrag } from '@/hooks/use-sheet-drag';

import styles from './filter-panel.module.css';
import panelStyles from './filters-panel.module.css';

type FilterPanelProps = Readonly<{
  count: number;
  isOpen: boolean;
  isDisabled?: boolean;
  triggerRef?: Ref<HTMLButtonElement> | undefined;
  onBeforeClose?: () => void;
  onOpenChange: (isOpen: boolean) => void;
  children: (close: () => void) => ReactNode;
}>;

export function FilterPanel({
  count,
  isOpen,
  isDisabled = false,
  triggerRef,
  onBeforeClose,
  onOpenChange,
  children,
}: FilterPanelProps) {
  const isDesktop = useIsDesktop();
  const buttonId = useId();
  const panelId = useId();
  const countId = useId();
  const handleRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDialogElement>(null);
  const isBackdropPressed = useRef(false);

  function close() {
    onBeforeClose?.();
    const panel = document.getElementById(panelId);
    if (!isDesktop && panel instanceof HTMLDialogElement) panel.close();
    onOpenChange(false);
    document.getElementById(buttonId)?.focus();
  }

  const closeOnBackdropClick = useEffectEvent(() => {
    close();
  });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!isOpen || panel === null) return undefined;

    function handleClick(event: MouseEvent) {
      const isBackdropClick = isBackdropPressed.current && event.target === panel;
      isBackdropPressed.current = false;
      if (isBackdropClick) closeOnBackdropClick();
    }

    if (isDesktop) {
      panel.setAttribute('open', '');
    } else {
      panel.showModal();
      panel.addEventListener('click', handleClick);
    }
    panel.focus({ preventScroll: true });

    return () => {
      if (isDesktop) panel.removeAttribute('open');
      else {
        panel.removeEventListener('click', handleClick);
        if (panel.open) panel.close();
      }
    };
  }, [isDesktop, isOpen]);
  const dragHandlers = useSheetDrag({ handleRef, onClose: close });
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;

    const hasNestedDialog = [...document.querySelectorAll('dialog[open]')].some(
      (dialog) => dialog !== panelRef.current,
    );
    if (!hasNestedDialog) {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    }
  });
  useEffect(() => {
    if (!isOpen || !isDesktop) {
      return;
    }
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('keydown', closeOnEscape, true);
    };
  }, [isDesktop, isOpen]);
  useOutsideClick({
    isActive: isOpen && isDesktop,
    readIsInside: (target) =>
      (target instanceof Element && target.closest('dialog[open]') !== null) ||
      [buttonId, panelId].some((id) => document.getElementById(id)?.contains(target) === true),
    onOutsideClick: close,
  });
  return (
    <div className={styles['filterPanel']}>
      <button
        id={buttonId}
        ref={triggerRef}
        type="button"
        className={count > 0 ? styles['activeButton'] : styles['button']}
        aria-label="Filters"
        aria-describedby={count === 0 ? undefined : countId}
        aria-expanded={isOpen}
        aria-controls={panelId}
        disabled={isDisabled}
        onClick={() => {
          if (isOpen) {
            close();
          } else {
            onOpenChange(true);
          }
        }}
      >
        <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        <span className={styles['label']}>Filters</span>
        {count > 0 && (
          <span className={styles['badge']} aria-hidden="true">
            {count}
          </span>
        )}
      </button>
      {count > 0 && (
        <span id={countId} className="visually-hidden">{`${String(count)} selected`}</span>
      )}
      {isOpen && (
        <>
          {isDesktop && <div className={panelStyles['backdrop']} aria-hidden="true" />}
          <dialog
            id={panelId}
            ref={panelRef}
            aria-label="Filters"
            tabIndex={-1}
            className={panelStyles['panel']}
            onCancel={(event) => {
              if (event.target !== event.currentTarget) return;
              event.preventDefault();
              event.stopPropagation();
              close();
            }}
            onPointerDown={(event) => {
              const bounds = event.currentTarget.getBoundingClientRect();
              isBackdropPressed.current =
                !isDesktop &&
                event.target === event.currentTarget &&
                (event.clientX < bounds.left ||
                  event.clientX > bounds.right ||
                  event.clientY < bounds.top ||
                  event.clientY > bounds.bottom);
              if (!isBackdropPressed.current) dragHandlers.onPointerDown(event);
            }}
            onPointerMove={dragHandlers.onPointerMove}
            onPointerUp={dragHandlers.onPointerUp}
            onPointerCancel={(event) => {
              isBackdropPressed.current = false;
              dragHandlers.onPointerCancel(event);
            }}
          >
            <span
              ref={handleRef}
              className={panelStyles['handle']}
              aria-hidden="true"
              data-sheet-drag-area
            />
            {children(close)}
          </dialog>
        </>
      )}
    </div>
  );
}
