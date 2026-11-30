import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useForm, useWatch } from 'react-hook-form';

import { DELETE_ICON_PATH, EDIT_ICON_PATH } from '@/components/action-button/action-icons';
import { EntityForm } from '@/components/entity-form/entity-form';
import { LoadError } from '@/components/load-error/load-error';
import { SelectField } from '@/components/select-field/select-field';
import { Sheet } from '@/components/sheet/sheet';
import { Skeleton } from '@/components/skeleton/skeleton';
import { ApiError } from '@/lib/api-error';

import {
  type Classification,
  type ClassificationKind,
  classificationMutations,
  classificationQueries,
} from '../api/classification-queries';
import {
  classificationNameSchema,
  type ClassificationNameValues,
  classificationReplacementSchema,
  type ClassificationReplacementValues,
  NAME_MAX_LENGTH,
} from '../schemas/account-form';
import styles from './classification-settings.module.css';

const CHECK_ICON_PATH = 'm5 12 5 5 9-10';
const TAG_ICON_PATH = 'M3 5a2 2 0 0 1 2-2h6l10 10-8 8L3 11zM7 7h.01';
const BACK_ICON_PATH = 'm15 6-6 6 6 6';
const CLOSE_ICON_PATH = 'M6 6l12 12M18 6 6 18';

type ClassificationSettingsProps = Readonly<{
  kind: ClassificationKind;
  backLabel: string;
  onCreated?: (classification: Classification) => void;
  onOpened?: () => void;
  onClosed?: () => void;
}>;

type SettingsView =
  | Readonly<{ kind: 'list' }>
  | Readonly<{ kind: 'create' }>
  | Readonly<{ kind: 'rename' | 'remove'; id: string }>;

type TypeNameFormProps = Readonly<{
  classification?: Classification;
  isPending: boolean;
  onBack: () => void;
  onSave: (
    submission: Readonly<{
      values: ClassificationNameValues;
      onError: (error: Error) => void;
    }>,
  ) => void;
}>;

function TypeNameForm({ classification, isPending, onBack, onSave }: TypeNameFormProps) {
  const errorId = useId();
  const form = useForm<ClassificationNameValues>({
    resolver: zodResolver(classificationNameSchema),
    defaultValues: { name: classification?.name ?? '' },
  });
  const { setFocus } = form;
  useLayoutEffect(() => {
    setFocus('name', { shouldSelect: classification !== undefined });
  }, [classification, setFocus]);

  const nameError = form.formState.errors.name?.message;
  const serverError = form.formState.errors.root?.['server']?.message;

  function showError(error: Error) {
    if (error instanceof ApiError) {
      const fieldError = error.fieldErrors.find(({ field }) => field === 'name');
      if (fieldError !== undefined) {
        form.setError('name', { message: fieldError.message }, { shouldFocus: true });
        return;
      }
    }

    form.setError('root.server', { message: error.message });
  }

  const submit = form.handleSubmit((values) => {
    if (!isPending) onSave({ values, onError: showError });
  });

  function cancelOnEscape(event: KeyboardEvent<HTMLInputElement | HTMLButtonElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (!isPending) onBack();
    }
  }

  return (
    <form
      className={styles['rename']}
      aria-label={classification === undefined ? 'New type' : `Rename ${classification.name}`}
      noValidate
      onSubmit={(event) => {
        event.stopPropagation();
        void submit(event);
      }}
    >
      <div>
        <input
          {...form.register('name')}
          className={styles['renameField']}
          aria-label="Type name"
          placeholder="Type name"
          aria-invalid={nameError !== undefined}
          aria-describedby={
            nameError !== undefined || serverError !== undefined ? errorId : undefined
          }
          maxLength={NAME_MAX_LENGTH}
          autoComplete="off"
          readOnly={isPending}
          onKeyDown={cancelOnEscape}
        />
        {classification?.is_default === true && (
          <span className={styles['defaultLabel']}>Default</span>
        )}
        {(nameError ?? serverError) !== undefined && (
          <p id={errorId} role="alert" className={styles['fieldError']}>
            {nameError ?? serverError}
          </p>
        )}
      </div>
      <div className={styles['actions']}>
        <button
          type="submit"
          className={`${styles['rowAction'] ?? ''} ${styles['save'] ?? ''}`}
          aria-label={classification === undefined ? 'Save type' : 'Save name'}
          title={classification === undefined ? 'Save type' : 'Save name'}
          onKeyDown={cancelOnEscape}
          disabled={isPending}
        >
          <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
            <path d={CHECK_ICON_PATH} />
          </svg>
        </button>
        <button
          type="button"
          className={styles['rowAction']}
          aria-label="Cancel editing"
          title="Cancel editing"
          onKeyDown={cancelOnEscape}
          disabled={isPending}
          onClick={onBack}
        >
          <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
            <path d={CLOSE_ICON_PATH} />
          </svg>
        </button>
      </div>
    </form>
  );
}

type RemoveTypeFormProps = Readonly<{
  kind: ClassificationKind;
  classification: Classification;
  classifications: readonly Classification[];
  onBack: () => void;
  onRemoved: () => void;
}>;

function RemoveTypeForm({
  kind,
  classification,
  classifications,
  onBack,
  onRemoved,
}: RemoveTypeFormProps) {
  const form = useForm<ClassificationReplacementValues>({
    resolver: zodResolver(classificationReplacementSchema),
    defaultValues: { replacement_id: '' },
  });
  const [isReplacementRequired, setIsReplacementRequired] = useState(classification.is_default);
  const replacementId = useWatch({ control: form.control, name: 'replacement_id' });
  const remove = useMutation(classificationMutations.delete(kind));
  const options = classifications
    .filter(({ id }) => id !== classification.id)
    .map(({ id, name }) => ({ value: id, label: name }));
  const isReplacementChosen = options.some(({ value }) => value === replacementId);
  const entityNames = kind === 'MONEY_ACCOUNT' ? 'accounts' : 'categories';

  return (
    <EntityForm
      title="Remove type"
      submitLabel="Remove type"
      isSubmitDisabled={remove.isPending || (isReplacementRequired && !isReplacementChosen)}
      error={form.formState.errors.root?.['server']?.message}
      onBack={onBack}
      onSubmit={(event) => {
        event.stopPropagation();
        void form.handleSubmit(() => {
          remove.mutate(
            {
              classification_id: classification.id,
              replacement_id: isReplacementChosen ? replacementId : undefined,
            },
            {
              onSuccess: onRemoved,
              onError: (error) => {
                if (
                  error instanceof ApiError &&
                  error.error_code === 'CLASSIFICATION_REPLACEMENT_REQUIRED'
                ) {
                  setIsReplacementRequired(true);
                  form.setError('replacement_id', {
                    message: `This type is in use. Choose where to move its ${entityNames}.`,
                  });
                } else {
                  form.setError('root.server', { message: error.message });
                }
              },
            },
          );
        })(event);
      }}
    >
      <p>Remove “{classification.name}”?</p>
      <SelectField
        label={`Move ${entityNames} to`}
        registration={form.register('replacement_id')}
        error={form.formState.errors.replacement_id?.message}
        options={[
          { value: '', label: isReplacementRequired ? 'Choose a type' : 'Choose a type if needed' },
          ...options,
        ]}
      />
      {classification.is_default && <p>The replacement will become the default type.</p>}
    </EntityForm>
  );
}

function ClassificationSheet({
  kind,
  backLabel,
  onCreated,
  onClose,
}: Omit<ClassificationSettingsProps, 'onOpened' | 'onClosed'> & Readonly<{ onClose: () => void }>) {
  const query = useQuery(classificationQueries.list(kind));
  const create = useMutation(classificationMutations.create(kind));
  const rename = useMutation(classificationMutations.rename(kind));
  const isSavingName = create.isPending || rename.isPending;
  const [view, setView] = useState<SettingsView>({ kind: 'list' });
  const focusId = useRef<string | undefined>(undefined);
  const listId = useId();
  const newTypeRef = useRef<HTMLButtonElement>(null);
  const title = kind === 'MONEY_ACCOUNT' ? 'Account types' : 'Category types';
  const activeClassification =
    view.kind === 'rename' || view.kind === 'remove'
      ? query.data?.find(({ id }) => id === view.id)
      : undefined;

  useLayoutEffect(() => {
    const id = focusId.current;
    if (id !== undefined) {
      (document.getElementById(`${listId}-${id}`) ?? newTypeRef.current)?.focus();
      focusId.current = undefined;
    }
  });

  function showList(id?: string) {
    focusId.current = id;
    setView({ kind: 'list' });
  }

  const saveName: TypeNameFormProps['onSave'] = ({ values, onError }) => {
    if (view.kind === 'create') {
      create.mutate(values, {
        onSuccess: (classification) => {
          onCreated?.(classification);
          showList(classification.id);
        },
        onError,
      });
    } else if (view.kind === 'rename') {
      rename.mutate(
        { classification_id: view.id, ...values },
        {
          onSuccess: (classification) => {
            showList(classification.id);
          },
          onError,
        },
      );
    }
  };

  function close() {
    if (!isSavingName) onClose();
  }

  return (
    <Sheet label={title} onClose={close}>
      {view.kind === 'remove' && activeClassification !== undefined && query.data !== undefined ? (
        <RemoveTypeForm
          kind={kind}
          classification={activeClassification}
          classifications={query.data}
          onBack={() => {
            showList(activeClassification.id);
          }}
          onRemoved={() => {
            showList();
          }}
        />
      ) : (
        <section className={styles['settings']}>
          <div className={styles['header']}>
            <button
              type="button"
              className={styles['rowAction']}
              aria-label={backLabel}
              disabled={isSavingName}
              onClick={close}
            >
              <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
                <path d={BACK_ICON_PATH} />
              </svg>
            </button>
            <h2 className={styles['title']}>{title}</h2>
          </div>
          {query.data === undefined ? (
            query.isError ? (
              <LoadError
                message="Could not load types."
                onRetry={() => {
                  void query.refetch();
                }}
              />
            ) : (
              <Skeleton className={styles['fieldSkeleton']} />
            )
          ) : (
            <>
              <ul className={styles['list']}>
                {query.data.map((classification) => (
                  <li key={classification.id} className={styles['row']}>
                    {view.kind === 'rename' && view.id === classification.id ? (
                      <TypeNameForm
                        classification={classification}
                        isPending={isSavingName}
                        onSave={saveName}
                        onBack={() => {
                          showList(classification.id);
                        }}
                      />
                    ) : (
                      <>
                        <span className={styles['rowIdentity']}>
                          {classification.name}
                          {classification.is_default && (
                            <span className={styles['defaultLabel']}>Default</span>
                          )}
                        </span>
                        <div className={styles['actions']}>
                          <button
                            type="button"
                            className={styles['rowAction']}
                            aria-label={`Edit ${classification.name}`}
                            title="Edit"
                            disabled={isSavingName}
                            id={`${listId}-${classification.id}`}
                            onClick={() => {
                              setView({ kind: 'rename', id: classification.id });
                            }}
                          >
                            <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
                              <path d={EDIT_ICON_PATH} />
                            </svg>
                          </button>
                          {query.data.length > 1 && (
                            <button
                              type="button"
                              className={`${styles['rowAction'] ?? ''} ${styles['danger'] ?? ''}`}
                              aria-label={`Delete ${classification.name}`}
                              title="Delete"
                              disabled={isSavingName}
                              onClick={() => {
                                setView({ kind: 'remove', id: classification.id });
                              }}
                            >
                              <svg
                                className={styles['icon']}
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                              >
                                <path d={DELETE_ICON_PATH} />
                              </svg>
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {view.kind === 'create' ? (
                <TypeNameForm
                  isPending={isSavingName}
                  onSave={saveName}
                  onBack={() => {
                    showList('new');
                  }}
                />
              ) : (
                <button
                  ref={newTypeRef}
                  type="button"
                  className={styles['newType']}
                  disabled={isSavingName}
                  onClick={() => {
                    setView({ kind: 'create' });
                  }}
                >
                  <span aria-hidden="true">+</span> New type
                </button>
              )}
            </>
          )}
        </section>
      )}
    </Sheet>
  );
}

export function ClassificationSettings({
  kind,
  backLabel,
  onCreated,
  onOpened,
  onClosed,
}: ClassificationSettingsProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={styles['manageTypes']}
        aria-haspopup="dialog"
        onClick={() => {
          onOpened?.();
          setIsOpen(true);
        }}
      >
        <svg className={styles['icon']} aria-hidden="true" viewBox="0 0 24 24">
          <path d={TAG_ICON_PATH} />
        </svg>
        Manage types
      </button>
      {isOpen &&
        createPortal(
          <ClassificationSheet
            kind={kind}
            backLabel={backLabel}
            {...(onCreated === undefined ? {} : { onCreated })}
            onClose={() => {
              setIsOpen(false);
              onClosed?.();
            }}
          />,
          document.body,
        )}
    </>
  );
}
