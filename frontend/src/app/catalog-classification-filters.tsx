import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';

import catalogStyles from '@/components/catalog-list/catalog-filters.module.css';
import { LoadError } from '@/components/load-error/load-error';
import { Sheet } from '@/components/sheet/sheet';
import { Skeleton } from '@/components/skeleton/skeleton';
import type { CategoryPurposeOption } from '@/features/accounts/api/category-purpose-filter';
import {
  type ClassificationKind,
  classificationQueries,
} from '@/features/accounts/api/classification-queries';
import { ClassificationSettings } from '@/features/accounts/components/classification-settings';
import filterStyles from '@/features/transactions/components/filter-panel.module.css';
import filtersPanelStyles from '@/features/transactions/components/filters-panel.module.css';
import type { components } from '@/lib/api-schema';

import styles from './catalog-classification-filters.module.css';

type CategoryPurpose = components['schemas']['CategoryPurpose'];

type CatalogClassificationFiltersProps = Readonly<{
  kind: ClassificationKind;
  chosenIds: readonly string[];
  total: number | undefined;
  onChoose: (ids: readonly string[]) => void;
  onClear: () => void;
  purpose?: Readonly<{
    options: readonly CategoryPurposeOption[];
    selected: CategoryPurpose | undefined;
    onChoose: (value: CategoryPurpose | undefined) => void;
  }>;
}>;

export function CatalogClassificationFilters({
  kind,
  chosenIds,
  total,
  onChoose,
  onClear,
  purpose,
}: CatalogClassificationFiltersProps) {
  const [isOpen, setIsOpen] = useState(false);
  const purposeName = useId();
  const countId = useId();
  const classifications = useQuery(classificationQueries.list(kind));
  const count = chosenIds.length + (purpose?.selected === undefined ? 0 : 1);
  const isMoneyAccount = kind === 'MONEY_ACCOUNT';
  const legend = isMoneyAccount ? 'Account type' : 'Category type';
  const entityName = isMoneyAccount ? 'account' : 'category';
  const entityNames = isMoneyAccount ? 'accounts' : 'categories';

  function close() {
    setIsOpen(false);
  }

  return (
    <>
      <button
        type="button"
        className={count === 0 ? filterStyles['button'] : filterStyles['activeButton']}
        aria-label="Filters"
        aria-describedby={count === 0 ? undefined : countId}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <svg className={filterStyles['icon']} aria-hidden="true" viewBox="0 0 24 24">
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        Filters
        {count > 0 && (
          <>
            <span className={filterStyles['badge']} aria-hidden="true">
              {count}
            </span>
            <span id={countId} className="visually-hidden">{`${String(count)} selected`}</span>
          </>
        )}
      </button>
      {isOpen && (
        <Sheet label="Filters" onClose={close} className={styles['filterSheet']}>
          <section className={styles['filters']}>
            <div className={styles['header']} data-sheet-drag-area>
              <h2>Filters</h2>
              <button
                type="button"
                className={styles['action']}
                disabled={count === 0}
                onClick={onClear}
              >
                Clear
              </button>
              <button
                type="button"
                className={styles['action']}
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
                    {[{ key: undefined, label: 'All' }, ...purpose.options].map(
                      ({ key, label }) => (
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
                      ),
                    )}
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
          </section>
        </Sheet>
      )}
    </>
  );
}
