import type { ReactNode } from 'react';

import type { components } from '@/lib/api-schema';

import {
  readGroupElementId,
  readGroupKey,
  type EntityDecision as Decision,
  type ImportGroup,
} from '../api/import-decisions';
import { BlankAssignment } from './blank-assignment';
import { EntityDecision, type ImportEntityOption, type ImportTypeChoice } from './entity-decision';
import styles from './entity-groups.module.css';
import controls from './import-controls.module.css';
import { ImportIcon } from './import-icon';

type DictionaryItem = components['schemas']['DictionaryItem'];
type Classification = components['schemas']['Classification'];

export type ImportMatchChoices = Readonly<{
  options: readonly ImportEntityOption[];
  moneyAccountTypes: readonly Classification[];
  expenseCategoryTypes: readonly Classification[];
  kinds: readonly DictionaryItem[];
  issues: readonly DictionaryItem[];
  purposes: readonly DictionaryItem[];
}>;

type DecisionNote = Readonly<{ note: string; highlightedNote: string | undefined }>;

function readDecisionNote({
  group,
  decision,
  choices,
  classifications,
}: Readonly<{
  group: ImportGroup;
  decision: Decision;
  choices: ImportMatchChoices;
  classifications: readonly Classification[];
}>): DecisionNote {
  const creation = decision.new_entity;
  if (decision.action !== 'CREATE' || creation === undefined || creation === null) {
    const existing = choices.options.find(({ id }) => id === decision.entity_id);
    const existingNote = {
      note: existing?.note ?? '',
      highlightedNote: existing?.highlightedNote,
    };
    return existingNote;
  }

  const typeName = classifications.find(({ id, is_default }) =>
    creation.classification_id == null ? is_default : id === creation.classification_id,
  )?.name;
  const purpose = choices.purposes.find(({ key }) => key === creation.category_purpose)?.label;
  const isIncomeCost = group.kind === 'CATEGORY' && creation.category_purpose === 'INCOME_COST';
  const details = [
    group.kind === 'MONEY_ACCOUNT' ? group.currency : null,
    group.kind === 'MONEY_ACCOUNT' || group.kind === 'CATEGORY' ? typeName : null,
    group.kind === 'CATEGORY' && !isIncomeCost ? purpose : null,
  ];
  const creationNote = {
    note: details.filter((detail) => detail != null).join(' · '),
    highlightedNote: isIncomeCost ? purpose : undefined,
  };
  return creationNote;
}

type EntityGroupsProps = Readonly<{
  importId: string;
  groups: readonly ImportGroup[];
  choices: ImportMatchChoices;
  isSaving: boolean;
  renderTypeChoice: (choice: ImportTypeChoice) => ReactNode;
  openGroup: string | null;
  onOpenGroup: (groupKey: string | null) => void;
  onSave: (change: Readonly<{ group: ImportGroup; decisions: readonly Decision[] }>) => void;
}>;

export function EntityGroups({
  importId,
  groups,
  choices,
  isSaving,
  renderTypeChoice,
  openGroup,
  onOpenGroup,
  onSave,
}: EntityGroupsProps) {
  return (
    <>
      {choices.kinds.map(({ key: kind, label }) => {
        const kindGroups = groups.filter((group) => group.kind === kind);
        if (kindGroups.length === 0) {
          return null;
        }
        const classifications =
          kind === 'MONEY_ACCOUNT'
            ? choices.moneyAccountTypes
            : kind === 'CATEGORY'
              ? choices.expenseCategoryTypes
              : [];
        return (
          <section key={kind} className={controls['card']} aria-label={label}>
            <h2 className={`${controls['cardTitle'] ?? ''} ${controls['stickyHead'] ?? ''}`}>
              {label} <span className={styles['count']}>{kindGroups.length}</span>
            </h2>
            <ul className={styles['groups']}>
              {kindGroups.map((group) => {
                const key = readGroupKey(group);
                const isOpen = openGroup === key;
                const isBlankAccount = group.kind === 'MONEY_ACCOUNT' && group.name === null;
                const issue = choices.issues.find(({ key }) => key === group.issue)?.label;
                const options = choices.options.filter(
                  (option) => option.kind === group.kind && option.currency === group.currency,
                );
                const firstDecision = group.decisions[0];
                const existingName = choices.options.find(
                  ({ id }) => id === firstDecision?.entity_id,
                )?.name;
                const decisionName =
                  group.decisions.length > 1
                    ? `${String(group.decisions.length)} assignments`
                    : (firstDecision?.new_entity?.name ??
                      existingName ??
                      group.name ??
                      'No location');
                const decisionNote =
                  firstDecision === undefined || group.decisions.length > 1
                    ? { note: '', highlightedNote: undefined }
                    : readDecisionNote({
                        group,
                        decision: firstDecision,
                        choices,
                        classifications,
                      });
                const name =
                  group.name ?? (group.currency !== null ? `Blank · ${group.currency}` : 'Blank');
                return (
                  <li
                    id={readGroupElementId(group)}
                    className={styles['group']}
                    data-open={isOpen}
                    key={key}
                  >
                    <button
                      type="button"
                      className={styles['groupHead']}
                      aria-expanded={isOpen}
                      onClick={() => {
                        onOpenGroup(isOpen ? null : key);
                      }}
                    >
                      <span className={styles['groupText']}>
                        <span
                          className={
                            group.name === null ? styles['blankName'] : styles['groupName']
                          }
                        >
                          {name}
                        </span>
                        <span className={styles['groupNote']}>
                          {group.row_count} {group.row_count === 1 ? 'row' : 'rows'}
                          {issue !== undefined && (
                            <span className={styles['issue']}>
                              <ImportIcon icon="warning" />
                              {issue}
                            </span>
                          )}
                        </span>
                      </span>
                      {firstDecision === undefined ? (
                        <span className={styles['choose']}>Choose</span>
                      ) : (
                        <span className={styles['decision']}>
                          <span
                            className={
                              firstDecision.action === 'CREATE'
                                ? styles['newBadge']
                                : styles['useBadge']
                            }
                          >
                            {firstDecision.action === 'CREATE' ? 'Create' : 'Use'}
                          </span>
                          <span className={styles['decisionText']}>
                            <span className={styles['decisionName']}>{decisionName}</span>
                            {(decisionNote.note !== '' ||
                              decisionNote.highlightedNote !== undefined) && (
                              <span className={styles['decisionNote']}>
                                {decisionNote.note}
                                {decisionNote.note !== '' &&
                                  decisionNote.highlightedNote !== undefined &&
                                  ' · '}
                                {decisionNote.highlightedNote !== undefined && (
                                  <span className={styles['highlightedNote']}>
                                    {decisionNote.highlightedNote}
                                  </span>
                                )}
                              </span>
                            )}
                          </span>
                        </span>
                      )}
                      <span className={styles['chevron']}>
                        <ImportIcon icon="next" />
                      </span>
                    </button>
                    {isOpen && (
                      <div className={styles['groupBody']}>
                        {isBlankAccount ? (
                          <BlankAssignment
                            importId={importId}
                            group={group}
                            groups={groups}
                            options={options}
                            isSaving={isSaving}
                            onSave={(decisions) => {
                              onSave({ group, decisions });
                            }}
                          />
                        ) : (
                          <EntityDecision
                            group={group}
                            options={options}
                            classifications={classifications}
                            purposes={choices.purposes}
                            isSaving={isSaving}
                            renderTypeChoice={renderTypeChoice}
                            onSave={(decision) => {
                              onSave({ group, decisions: [decision] });
                            }}
                          />
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </>
  );
}
