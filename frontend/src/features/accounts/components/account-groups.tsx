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
import styles from './account-groups.module.css';
import { AccountRow } from './account-row';
import { AccountRowSkeleton } from './account-row-skeleton';

type Account = components['schemas']['Account'];

const ACCOUNT_SKELETON_COUNT = 3;

type AccountGroupsProps = Readonly<{
  accounts: readonly Account[] | undefined;
  classifications: readonly Classification[] | undefined;
  topAccountId: string | undefined;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  listSearchParams: URLSearchParams;
  isParamIgnored: boolean;
}>;

export function AccountGroups({
  accounts,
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
  const isLoading = accounts === undefined || currencyMinorUnitsLoad.status === 'pending';
  return (
    <section
      className={styles['accountGroups']}
      aria-label={isLoading ? undefined : 'Account balances'}
      aria-busy={isLoading}
    >
      <div className={styles['columns']} aria-hidden="true">
        <span>Account</span>
        <span className={styles['amountColumn']}>In {baseCurrency}</span>
      </div>
      {currencyMinorUnitsLoad.status === 'error' && (
        <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
      )}
      {isLoading && currencyMinorUnitsLoad.status !== 'error' && (
        <ul className={styles['accounts']}>
          {listSkeletonKeys(ACCOUNT_SKELETON_COUNT).map((key) => (
            <AccountRowSkeleton key={key} />
          ))}
        </ul>
      )}
      {accounts !== undefined && currencyMinorUnits !== undefined && (
        <ul className={styles['accounts']}>
          {accounts.map((account) => {
            if (account.currency === null) return null;
            const isShownByDefault = selectedAccountId === undefined && account.id === topAccountId;
            return (
              <AccountRow
                key={account.id}
                account={{ ...account, currency: account.currency }}
                baseCurrency={baseCurrency}
                currencyMinorUnits={currencyMinorUnits}
                typeLabel={readClassificationLabel({
                  classifications,
                  classificationId: account.classification_id,
                })}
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
          })}
        </ul>
      )}
    </section>
  );
}
