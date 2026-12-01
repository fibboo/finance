import { useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

import { LoadError } from '@/components/load-error/load-error';
import { SelectField } from '@/components/select-field/select-field';
import fieldStyles from '@/components/select-field/select-field.module.css';
import { Skeleton } from '@/components/skeleton/skeleton';
import { useOutsideClick } from '@/hooks/use-outside-click';

import type { Classification, ClassificationKind } from '../api/classification-queries';

import styles from './classification-choice.module.css';
import { ClassificationSettings } from './classification-settings';

type ClassificationChoiceProps = Readonly<{
  classifications: readonly Classification[] | undefined;
  isError: boolean;
  registration: UseFormRegisterReturn;
  onRetry: () => void;
  creation?: Readonly<{
    kind: ClassificationKind;
    selectedId: string;
    onChoose: (id: string) => void;
    onManageClosed?: () => void;
  }>;
}>;

export function ClassificationChoice({
  classifications,
  isError,
  registration,
  onRetry,
  creation,
}: ClassificationChoiceProps) {
  const [isOpen, setIsOpen] = useState(false);
  const picker = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<HTMLDivElement>(null);
  const isManaging = useRef(false);
  const labelId = useId();
  const valueId = useId();
  const optionsId = useId();

  useOutsideClick({
    isActive: isOpen,
    readIsInside: (target) => isManaging.current || picker.current?.contains(target) === true,
    readIsOutsideClickAllowed: () => true,
    onOutsideClick: () => {
      setIsOpen(false);
    },
  });

  function closePicker() {
    setIsOpen(false);
    trigger.current?.focus();
  }
  const closeOnEscape = useEffectEvent((event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closePicker();
    }
  });

  const closeOnFocusOut = useEffectEvent((event: FocusEvent) => {
    if (
      !isManaging.current &&
      picker.current?.contains(event.relatedTarget instanceof Node ? event.relatedTarget : null) !==
        true
    ) {
      setIsOpen(false);
    }
  });

  useLayoutEffect(() => {
    const element = picker.current;
    if (isOpen && element !== null) {
      const choices = options.current;
      (
        choices?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]') ??
        choices?.querySelector<HTMLButtonElement>('button')
      )?.focus();
      element.addEventListener('keydown', closeOnEscape);
      element.addEventListener('focusout', closeOnFocusOut);
      return () => {
        element.removeEventListener('keydown', closeOnEscape);
        element.removeEventListener('focusout', closeOnFocusOut);
      };
    }
    return undefined;
  }, [isOpen]);

  if (classifications === undefined) {
    return isError ? (
      <LoadError message="Could not load types." onRetry={onRetry} />
    ) : (
      <Skeleton className={styles['skeleton']} />
    );
  }

  if (creation === undefined) {
    return classifications.length < 2 ? null : (
      <SelectField
        label="Type"
        registration={registration}
        options={classifications.map(({ id, name }) => ({ value: id, label: name }))}
      />
    );
  }

  const selected = classifications.find(({ id }) => id === creation.selectedId);

  return (
    <div className={fieldStyles['selectField']} role="group" aria-labelledby={labelId} ref={picker}>
      <span id={labelId} className={fieldStyles['label']}>
        Type
      </span>
      <div className={fieldStyles['control']}>
        <button
          ref={trigger}
          type="button"
          className={`${fieldStyles['select'] ?? ''} ${styles['trigger'] ?? ''}`}
          aria-labelledby={`${labelId} ${valueId}`}
          aria-expanded={isOpen}
          aria-controls={optionsId}
          onClick={() => {
            setIsOpen(!isOpen);
          }}
        >
          <span id={valueId}>{selected?.name ?? 'Choose a type'}</span>
        </button>
      </div>
      {isOpen && (
        <div
          ref={options}
          id={optionsId}
          className={styles['options']}
          role="group"
          aria-label="Type options"
        >
          {classifications.map(({ id, name }) => (
            <button
              key={id}
              type="button"
              className={styles['option']}
              aria-pressed={id === selected?.id}
              onClick={() => {
                creation.onChoose(id);
                closePicker();
              }}
            >
              {name}
            </button>
          ))}
          <div className={styles['manage']}>
            <ClassificationSettings
              kind={creation.kind}
              backLabel="Back to creation form"
              onCreated={({ id }) => {
                creation.onChoose(id);
              }}
              onOpened={() => {
                isManaging.current = true;
              }}
              onClosed={() => {
                creation.onManageClosed?.();
                requestAnimationFrame(() => {
                  isManaging.current = false;
                  closePicker();
                });
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
