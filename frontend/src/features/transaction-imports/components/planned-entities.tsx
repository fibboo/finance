import type { components } from '@/lib/api-schema';

import controls from './import-controls.module.css';
import styles from './planned-entities.module.css';

type PlannedEntitiesProps = Readonly<{
  groups: readonly components['schemas']['ImportEntityGroup'][];
  kinds: readonly components['schemas']['DictionaryItem'][];
}>;

export function PlannedEntities({ groups, kinds }: PlannedEntitiesProps) {
  const planned = groups.flatMap((group) =>
    group.decisions.flatMap((decision) =>
      decision.action === 'CREATE' && decision.new_entity != null
        ? [{ kind: group.kind, entity: decision.new_entity }]
        : [],
    ),
  );
  const unique = planned.filter(
    (entry, index) =>
      planned.findIndex(
        (other) =>
          other.kind === entry.kind &&
          other.entity.name === entry.entity.name &&
          other.entity.currency === entry.entity.currency,
      ) === index,
  );
  if (unique.length === 0) {
    return null;
  }

  return (
    <section className={controls['card']} aria-labelledby="planned-entities-title">
      <h2
        id="planned-entities-title"
        className={`${styles['title'] ?? ''} ${controls['stickyHead'] ?? ''}`}
      >
        To create <span className={styles['count']}>{unique.length}</span>
      </h2>
      <ul className={styles['list']}>
        {unique.map(({ kind, entity }) => (
          <li key={`${kind}:${entity.name}:${entity.currency ?? ''}`}>
            <span className={styles['kind']}>
              {kinds.find((item) => item.key === kind)?.label ?? kind}
            </span>
            {entity.name}
            {entity.currency != null && <span className={styles['note']}>{entity.currency}</span>}
          </li>
        ))}
      </ul>
    </section>
  );
}
