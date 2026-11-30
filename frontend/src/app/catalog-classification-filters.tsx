import { useQuery } from '@tanstack/react-query';
import { type Ref, useId, useRef } from 'react';

import catalogStyles from '@/components/catalog-list/catalog-filters.module.css';
import { DeletedFilterSwitch } from '@/components/catalog-list/deleted-filter-switch';
import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import type { CategoryPurposeOption } from '@/features/accounts/api/category-purpose-filter';
import {
  type Classification,
  type ClassificationKind,
  classificationQueries,
} from '@/features/accounts/api/classification-queries';
import { ClassificationSettings } from '@/features/accounts/components/classification-settings';
import { FilterPanel } from '@/features/transactions/components/filter-panel';
import filtersPanelStyles from '@/features/transactions/components/filters-panel.module.css';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import type { components } from '@/lib/api-schema';

import styles from './catalog-classification-filters.module.css';

type CategoryPurpose = components['schemas']['CategoryPurpose'];

type CatalogClassificationFiltersProps = Readonly<{
  kind: ClassificationKind;
  chosenIds: readonly string[];
  total: number | undefined;
  isOpen: boolean;
  triggerRef: Ref<HTMLButtonElement>;
  onOpenChange: (isOpen: boolean) => void;
  onChoose: (ids: readonly string[]) => void;
  onClear: () => void;
  isDeletedShown: boolean;
  onDeletedShownChange: (isShown: boolean) => void;
  purpose?: Readonly<{
    options: readonly CategoryPurposeOption[];
    selected: CategoryPurpose | undefined;
    onChoose: (value: CategoryPurpose | undefined) => void;
  }>;
}>;

export function readCatalogFilterSummary({
  classifications,
  chosenIds,
  purposeLabel,
  isDeletedShown,
}: Readonly<{
  classifications: readonly Classification[] | undefined;
  chosenIds: readonly string[];
  purposeLabel?: string | undefined;
  isDeletedShown: boolean;
}>): readonly string[] {
  const typeLabels = classifications
    ?.filter(({ id }) => chosenIds.includes(id))
    .map(({ name }) => name)
    .join(', ');
  const labels = [purposeLabel, typeLabels, isDeletedShown ? 'Deleted' : undefined].filter(
    (label) => label !== undefined && label.length > 0,
  );
  const summary = labels.length === 0 ? [] : [labels.join(' · ')];
  return summary;
}

export function CatalogClassificationFilters({
  kind,
  chosenIds,
  total,
  isOpen,
  triggerRef,
  onOpenChange,
  onChoose,
  onClear,
  isDeletedShown,
  onDeletedShownChange,
  purpose,
}: CatalogClassificationFiltersProps) {
  const purposeName = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const deletedSwitchRef = useRef<HTMLInputElement>(null);
  const isDesktop = useIsDesktop();
  const classifications = useQuery(classificationQueries.list(kind));
  const count =
    chosenIds.length + (purpose?.selected === undefined ? 0 : 1) + Number(isDeletedShown);
  const isMoneyAccount = kind === 'MONEY_ACCOUNT';
  const legend = isMoneyAccount ? 'Account type' : 'Category type';
  const entityName = isMoneyAccount ? 'account' : 'category';
  const entityNames = isMoneyAccount ? 'accounts' : 'categories';

  return (
    <FilterPanel count={count} isOpen={isOpen} triggerRef={triggerRef} onOpenChange={onOpenChange}>
      {(close) => (
        <>
          <div className={filtersPanelStyles['header']} data-sheet-drag-area>
            <h2 className={filtersPanelStyles['title']}>Filters</h2>
            <button
              type="button"
              className={`${filtersPanelStyles['reset'] ?? ''} ${styles['clear'] ?? ''}`}
              disabled={count === 0}
              onClick={() => {
                const focusTarget = isDesktop ? deletedSwitchRef.current : closeButtonRef.current;
                focusTarget?.focus();
                onClear();
              }}
            >
              Clear
            </button>
            <button
              type="button"
              className={filtersPanelStyles['close']}
              ref={closeButtonRef}
              aria-label="Close filters"
              onClick={close}
            >
              ×
            </button>
          </div>
          <div className={filtersPanelStyles['content']}>
            {purpose !== undefined && (
              <fieldset className={styles['purposeFilter']} aria-label="Category purpose">
                <legend className={styles['legend']}>Purpose</legend>
                <div className={styles['purposeOptions']}>
                  {[{ key: undefined, label: 'All' }, ...purpose.options].map(({ key, label }) => (
                    <label key={key ?? 'all'} className={styles['purposeOption']}>
                      <input
                        type="radio"
                        name={purposeName}
                        checked={purpose.selected === key}
                        onChange={() => {
                          purpose.onChoose(key);
                        }}
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <div>
              {classifications.data === undefined ? (
                classifications.isError ? (
                  <LoadError
                    message="Could not load types."
                    onRetry={() => {
                      void classifications.refetch();
                    }}
                  />
                ) : (
                  <Skeleton className={styles['skeleton']} />
                )
              ) : (
                classifications.data.length > 0 && (
                  <fieldset className={styles['typeFilter']} aria-label={legend}>
                    <legend className={styles['legend']}>Type</legend>
                    <div className={styles['typeOptions']}>
                      {classifications.data.map(({ id, name }) => (
                        <label key={id} className={catalogStyles['check']}>
                          <input
                            type="checkbox"
                            className={catalogStyles['checkbox']}
                            checked={chosenIds.includes(id)}
                            onChange={(event) => {
                              const nextIds = event.target.checked
                                ? [...chosenIds, id]
                                : chosenIds.filter((chosenId) => chosenId !== id);
                              onChoose(nextIds);
                            }}
                          />
                          {name}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                )
              )}
              <div className={styles['manageTypes']}>
                <ClassificationSettings kind={kind} backLabel="Back to filters" />
              </div>
            </div>
            <DeletedFilterSwitch
              inputRef={deletedSwitchRef}
              isInPanel
              isShown={isDeletedShown}
              onChange={onDeletedShownChange}
            />
          </div>
          <button
            type="button"
            className={filtersPanelStyles['show']}
            aria-busy={total === undefined}
            onClick={close}
          >
            {total === undefined
              ? `Show ${entityNames}`
              : `Show ${String(total)} ${total === 1 ? entityName : entityNames}`}
          </button>
        </>
      )}
    </FilterPanel>
  );
}
