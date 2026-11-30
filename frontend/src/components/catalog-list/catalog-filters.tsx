import { useId, type ReactNode } from 'react';

import { Skeleton } from '@/components/skeleton/skeleton';

import styles from './catalog-filters.module.css';

type CatalogSegment<Key extends string> =
  | Readonly<{ kind: 'pending' }>
  | Readonly<{
      kind: 'shown';
      legend: string;
      options: readonly Readonly<{ key: Key; label: string }>[];
      chosenKeys: readonly Key[];
      onChoose: (keys: readonly Key[]) => void;
    }>;

type CatalogFiltersProps<Key extends string> = Readonly<{
  segment: CatalogSegment<Key> | undefined;
  summary?: ReactNode;
  isDeletedShown?: boolean;
  onDeletedShownChange?: (isDeletedShown: boolean) => void;
}>;

export function CatalogFilters<Key extends string>({
  segment,
  summary,
  isDeletedShown,
  onDeletedShownChange,
}: CatalogFiltersProps<Key>) {
  const name = useId();
  return (
    <div
      className={[
        styles['catalogFilters'],
        summary === undefined ? undefined : styles['withSummary'],
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {summary !== undefined && <div className={styles['summary']}>{summary}</div>}
      {segment?.kind === 'pending' && <Skeleton className={styles['segmentSkeleton']} />}
      {segment?.kind === 'shown' && segment.options.length > 2 && (
        <fieldset className={`${styles['segment'] ?? ''} ${styles['checks'] ?? ''}`}>
          <legend className="visually-hidden">{segment.legend}</legend>
          {segment.options.map((option) => (
            <label key={option.key} className={styles['check']}>
              <input
                type="checkbox"
                className={styles['checkbox']}
                checked={segment.chosenKeys.includes(option.key)}
                onChange={(event) => {
                  segment.onChoose(
                    segment.options
                      .map(({ key }) => key)
                      .filter((key) =>
                        key === option.key
                          ? event.target.checked
                          : segment.chosenKeys.includes(key),
                      ),
                  );
                }}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
      )}
      {segment?.kind === 'shown' && segment.options.length <= 2 && (
        <fieldset className={styles['segment']}>
          <legend className="visually-hidden">{segment.legend}</legend>
          {[{ key: undefined, label: 'All' }, ...segment.options].map((option) => (
            <label key={option.key ?? 'ALL'} className={styles['option']}>
              <input
                type="radio"
                name={name}
                className={styles['input']}
                checked={
                  segment.chosenKeys.length === 1
                    ? segment.chosenKeys[0] === option.key
                    : option.key === undefined
                }
                onChange={() => {
                  segment.onChoose(option.key === undefined ? [] : [option.key]);
                }}
              />
              {option.label}
            </label>
          ))}
        </fieldset>
      )}
      {onDeletedShownChange !== undefined && (
        <DeletedFilter isShown={isDeletedShown ?? false} onChange={onDeletedShownChange} />
      )}
    </div>
  );
}

export function DeletedFilter({
  isShown,
  onChange,
}: Readonly<{ isShown: boolean; onChange: (isShown: boolean) => void }>) {
  return (
    <label className={styles['toggle']}>
      <input
        type="checkbox"
        role="switch"
        className={styles['switch']}
        checked={isShown}
        onChange={(event) => {
          onChange(event.target.checked);
        }}
      />
      Deleted
    </label>
  );
}
