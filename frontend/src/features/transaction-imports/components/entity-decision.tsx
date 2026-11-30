import { zodResolver } from '@hookform/resolvers/zod';
import { useState, type ReactNode, type SubmitEvent } from 'react';
import { useForm, useWatch, type UseFormRegisterReturn } from 'react-hook-form';

import { EntityPicker, type EntityPickerItem } from '@/components/entity-picker/entity-picker';
import { SelectField } from '@/components/select-field/select-field';
import { TextField } from '@/components/text-field/text-field';
import type { components } from '@/lib/api-schema';

import type { EntityDecision as Decision, ImportGroup } from '../api/import-decisions';
import {
  NAME_MAX_LENGTH,
  entityCreationSchema,
  type EntityCreation,
  type EntityCreationInput,
} from '../schemas/decisions';
import styles from './entity-decision.module.css';
import controls from './import-controls.module.css';

export type ImportEntityOption = EntityPickerItem &
  Readonly<{
    kind: ImportGroup['kind'];
    currency: string | null;
  }>;

type Classification = components['schemas']['Classification'];

export type ImportTypeChoice = Readonly<{
  kind: Extract<ImportGroup['kind'], 'MONEY_ACCOUNT' | 'CATEGORY'>;
  selectedId: string;
  registration: UseFormRegisterReturn;
  onChoose: (id: string) => void;
}>;
type DictionaryItem = components['schemas']['DictionaryItem'];

type EntityDecisionProps = Readonly<{
  group: ImportGroup;
  options: readonly ImportEntityOption[];
  classifications: readonly Classification[];
  purposes: readonly DictionaryItem[];
  isSaving: boolean;
  renderTypeChoice: (choice: ImportTypeChoice) => ReactNode;
  onSave: (decision: Decision) => void;
}>;

export function EntityDecision({
  group,
  options,
  classifications,
  purposes,
  isSaving,
  renderTypeChoice,
  onSave,
}: EntityDecisionProps) {
  const decision = group.decisions[0];
  const [chosenAction, setAction] = useState<Decision['action'] | undefined>(undefined);
  const action = chosenAction ?? decision?.action ?? 'USE_EXISTING';
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  const creation = decision?.new_entity;
  const startingClassification = classifications.find(({ is_default }) => is_default)?.id ?? '';
  const {
    control,
    register,
    setValue,
    handleSubmit,
    formState: { errors },
  } = useForm<EntityCreationInput, unknown, EntityCreation>({
    resolver: zodResolver(entityCreationSchema),
    defaultValues: {
      name: creation?.name ?? group.name ?? 'No location',
      classification_id:
        creation === undefined || creation === null
          ? startingClassification
          : (creation.classification_id ?? ''),
      category_purpose: creation?.category_purpose ?? 'PERSONAL',
    },
  });
  const selectedType = useWatch({ control, name: 'classification_id' });
  const candidates = options.filter(({ id }) => group.candidate_ids.includes(id));

  function selectExisting(id: string) {
    if (isSaving) {
      return;
    }
    onSave({
      kind: group.kind,
      name: group.name,
      currency: group.currency,
      action: 'USE_EXISTING',
      entity_id: id,
    });
    setIsPickerOpen(false);
  }

  function saveCreation({ name, classification_id, category_purpose }: EntityCreation) {
    const newEntity = {
      name,
      currency: group.currency,
      classification_id: classification_id === '' ? null : classification_id,
      category_purpose: group.kind === 'CATEGORY' ? category_purpose : null,
    };
    if (
      !isSaving &&
      (decision?.action !== 'CREATE' ||
        creation?.name !== name ||
        (creation.classification_id ?? null) !== newEntity.classification_id ||
        (creation.category_purpose ?? null) !== newEntity.category_purpose)
    ) {
      onSave({
        kind: group.kind,
        name: group.name,
        currency: group.currency,
        action: 'CREATE',
        new_entity: newEntity,
      });
    }
  }

  function submitCreation(event?: SubmitEvent<HTMLFormElement>) {
    void handleSubmit(saveCreation)(event);
  }

  if (group.issue === 'CURRENCY_CONFLICT') {
    return (
      <p className={controls['text']}>
        Use a consistent currency for this account in the file, then upload it again.
      </p>
    );
  }

  return (
    <div className={styles['editor']}>
      <div className={styles['modes']}>
        <button
          type="button"
          aria-pressed={action === 'USE_EXISTING'}
          disabled={isSaving}
          onClick={() => {
            setAction('USE_EXISTING');
          }}
        >
          Use existing
        </button>
        <button
          type="button"
          aria-pressed={action === 'CREATE'}
          disabled={isSaving}
          onClick={() => {
            setAction('CREATE');
            setIsPickerOpen(false);
          }}
        >
          Create
        </button>
      </div>
      {action === 'USE_EXISTING' &&
        (isPickerOpen ? (
          <EntityPicker
            title="Choose an existing entry"
            searchLabel="Search existing entries"
            emptyText="No compatible entries."
            items={options}
            selectedId={decision?.entity_id ?? undefined}
            onSelect={selectExisting}
            create={undefined}
            onBack={() => {
              setIsPickerOpen(false);
            }}
          />
        ) : (
          <>
            {candidates.map((candidate) => (
              <button
                key={candidate.id}
                type="button"
                className={styles['candidate']}
                aria-pressed={candidate.id === decision?.entity_id}
                disabled={isSaving}
                onClick={() => {
                  selectExisting(candidate.id);
                }}
              >
                <span>{candidate.name}</span>
                <span className={controls['muted']}>{candidate.note}</span>
              </button>
            ))}
            <button
              type="button"
              className={controls['secondaryButton']}
              disabled={isSaving}
              onClick={() => {
                setIsPickerOpen(true);
              }}
            >
              Choose another
            </button>
          </>
        ))}
      {action === 'CREATE' && (
        <form onSubmit={submitCreation}>
          <fieldset className={styles['fields']} disabled={isSaving}>
            <TextField
              label="Name"
              registration={register('name', {
                onBlur: () => {
                  if (decision?.action === 'CREATE') {
                    submitCreation();
                  }
                },
              })}
              placeholder={undefined}
              maxLength={NAME_MAX_LENGTH}
              isOptional={false}
              isMultiline={false}
              error={errors.name?.message}
            />
            {group.kind === 'MONEY_ACCOUNT' && (
              <label className={styles['readOnlyField']}>
                Currency
                <input value={group.currency ?? ''} readOnly />
              </label>
            )}
            {(group.kind === 'MONEY_ACCOUNT' || group.kind === 'CATEGORY') &&
              renderTypeChoice({
                kind: group.kind,
                selectedId: selectedType === '' ? startingClassification : selectedType,
                registration: register('classification_id'),
                onChoose: (id) => {
                  if (isSaving) {
                    return;
                  }
                  setValue('classification_id', id, { shouldDirty: true });
                  if (decision?.action === 'CREATE') {
                    submitCreation();
                  }
                },
              })}
            {group.kind === 'CATEGORY' && (
              <SelectField
                label="Purpose"
                registration={register('category_purpose', {
                  onChange: () => {
                    if (decision?.action === 'CREATE') {
                      submitCreation();
                    }
                  },
                })}
                options={purposes.map(({ key, label }) => ({ value: key, label }))}
                error={errors.category_purpose?.message}
              />
            )}
            {decision?.action !== 'CREATE' && (
              <div>
                <button type="submit" className={controls['primaryButton']}>
                  Save creation
                </button>
              </div>
            )}
          </fieldset>
        </form>
      )}
    </div>
  );
}
