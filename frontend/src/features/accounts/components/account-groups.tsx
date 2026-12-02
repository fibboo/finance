import type { ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router';

import { LoadError } from '@/components/load-error/load-error';
import { listSkeletonKeys } from '@/components/skeleton/skeleton-keys';
import { ARROW_KEY_SELECTION_STATE, useArrowKeySelection } from '@/hooks/use-arrow-key-selection';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import type { components } from '@/lib/api-schema';
import { readClassificationLabel } from '@/lib/classification-label';
import { CURRENCIES_LOAD_ERROR, type CurrencyMinorUnitsLoad } from '@/lib/format-money';

import {
  readAccountLinkId,
  readSelectedAccountId,
  writeSelectedAccount,
} from '../api/selected-account';
import type { Classification } from '../api/classification-queries';
import { AccountGroup } from './account-group';
import { type AccountGroup as Group, readNearestOpenGroup } from './account-group-list';
import styles from './account-groups.module.css';
import { AccountRow } from './account-row';
import { AccountRowSkeleton } from './account-row-skeleton';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

const ACCOUNT_SKELETON_COUNT = 3;
const ALL_COLLAPSED_NOTE = 'All groups are collapsed. Balances remain visible.';

export type AccountListLayout =
  | Readonly<{ kind: 'flat'; accounts: readonly Account[] | undefined }>
  | Readonly<{
      kind: 'grouped';
      groups: readonly Group[] | undefined;
      renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
      onCollapse: (typeId: string) => void;
      onExpand: (typeId: string) => void;
    }>;

type AccountGroupsProps = Readonly<{
  layout: AccountListLayout;
  classifications: readonly Classification[] | undefined;
  topAccountId: string | undefined;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  listSearchParams: URLSearchParams;
  isParamIgnored: boolean;
}>;

export function AccountGroups({
  layout,
  classifications,
  topAccountId,
  baseCurrency,
  currencyMinorUnitsLoad,
  listSearchParams,
  isParamIgnored,
}: AccountGroupsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const isDesktop = useIsDesktop();
  const arrowKeySelection = useArrowKeySelection({
    list: 'accounts',
    orientation: 'vertical',
    isFocusRequired: false,
  });
  const selectedAccountId = isParamIgnored ? undefined : readSelectedAccountId(searchParams);
  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const isListLoaded =
    layout.kind === 'flat' ? layout.accounts !== undefined : layout.groups !== undefined;
  const isLoading = !isListLoaded || currencyMinorUnitsLoad.status === 'pending';
  const isListShown = isListLoaded && currencyMinorUnitsLoad.status === 'success';

  function renderAccount(account: Account, isTypeShown: boolean) {
    if (account.currency === null || currencyMinorUnits === undefined) return null;
    const isShownByDefault = selectedAccountId === undefined && account.id === topAccountId;
    return (
      <AccountRow
        key={account.id}
        account={{ ...account, currency: account.currency }}
        baseCurrency={baseCurrency}
        currencyMinorUnits={currencyMinorUnits}
        typeLabel={
          isTypeShown
            ? readClassificationLabel({
                classifications,
                classificationId: account.classification_id,
              })
            : undefined
        }
        linkId={readAccountLinkId(account.id)}
        to={{
          search: writeSelectedAccount({
            searchParams: listSearchParams,
            accountId: account.id,
          }).toString(),
        }}
        isSelected={account.id === selectedAccountId}
        isShownByDefault={isShownByDefault}
        arrowKeySelection={arrowKeySelection}
      />
    );
  }

  function toggleGroup({
    group,
    groups,
    onCollapse,
    onExpand,
  }: Readonly<{
    group: Group;
    groups: readonly Group[];
    onCollapse: (typeId: string) => void;
    onExpand: (typeId: string) => void;
  }>) {
    if (!group.isOpen) {
      onExpand(group.typeId);
      return;
    }

    const shownAccountId = selectedAccountId ?? (isDesktop ? topAccountId : undefined);
    const isShownInGroup = group.accounts.some((account) => account.id === shownAccountId);
    const nextAccount = readNearestOpenGroup({ groups, typeId: group.typeId })?.accounts[0];
    flushSync(() => {
      onCollapse(group.typeId);
    });
    if (!isShownInGroup) {
      return;
    }

    setSearchParams(
      writeSelectedAccount({ searchParams: listSearchParams, accountId: nextAccount?.id }),
      { replace: true, preventScrollReset: true, state: ARROW_KEY_SELECTION_STATE },
    );
    if (nextAccount !== undefined) {
      const nextLink = document.getElementById(readAccountLinkId(nextAccount.id));
      nextLink?.focus({ preventScroll: true });
      nextLink?.scrollIntoView({ block: 'nearest' });
    }
  }

  return (
    <section
      className={layout.kind === 'flat' ? styles['accountGroups'] : styles['typeGroups']}
      aria-label={isLoading ? undefined : 'Account balances'}
      aria-busy={isLoading}
    >
      {currencyMinorUnitsLoad.status === 'error' && (
        <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
      )}
      {isLoading && currencyMinorUnitsLoad.status !== 'error' && (
        <ul className={layout.kind === 'flat' ? styles['accounts'] : styles['skeletonAccounts']}>
          {listSkeletonKeys(ACCOUNT_SKELETON_COUNT).map((key) => (
            <AccountRowSkeleton key={key} />
          ))}
        </ul>
      )}
      {isListShown && layout.kind === 'flat' && layout.accounts !== undefined && (
        <ul className={styles['accounts']}>
          {layout.accounts.map((account) => renderAccount(account, true))}
        </ul>
      )}
      {isListShown &&
        layout.kind === 'grouped' &&
        layout.groups?.map((group, _index, groups) => (
          <AccountGroup
            key={group.typeId}
            group={group}
            renderBalance={layout.renderBalance}
            renderAccount={(account) => renderAccount(account, false)}
            onToggle={(toggledGroup) => {
              toggleGroup({
                group: toggledGroup,
                groups,
                onCollapse: layout.onCollapse,
                onExpand: layout.onExpand,
              });
            }}
          />
        ))}
      {isListShown &&
        layout.kind === 'grouped' &&
        layout.groups !== undefined &&
        layout.groups.length > 0 &&
        layout.groups.every((group) => !group.isOpen) && (
          <p className={styles['allCollapsed']}>{ALL_COLLAPSED_NOTE}</p>
        )}
    </section>
  );
}
