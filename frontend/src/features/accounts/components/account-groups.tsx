import type { ReactNode } from 'react';
import { useSearchParams } from 'react-router';

import { LoadError } from '@/components/load-error/load-error';
import { listSkeletonKeys } from '@/components/skeleton/skeleton-keys';
import { useArrowKeySelection } from '@/hooks/use-arrow-key-selection';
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
import type { AccountGroup as Group } from './account-group-list';
import styles from './account-groups.module.css';
import { AccountRow } from './account-row';
import { AccountRowSkeleton } from './account-row-skeleton';

type Account = components['schemas']['Account'];
type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

const ACCOUNT_SKELETON_COUNT = 3;

export type AccountListLayout =
  | Readonly<{ kind: 'flat'; accounts: readonly Account[] | undefined; isTypeShown: boolean }>
  | Readonly<{
      kind: 'grouped';
      groups: readonly Group[] | undefined;
      renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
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
  const [searchParams] = useSearchParams();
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
          {layout.accounts.map((account) => renderAccount(account, layout.isTypeShown))}
        </ul>
      )}
      {isListShown &&
        layout.kind === 'grouped' &&
        layout.groups?.map((group) => (
          <AccountGroup key={group.typeId} group={group} renderBalance={layout.renderBalance}>
            <ul className={`${styles['accounts'] ?? ''} ${styles['groupAccounts'] ?? ''}`}>
              {group.accounts.map((account) => renderAccount(account, false))}
            </ul>
          </AccountGroup>
        ))}
    </section>
  );
}
