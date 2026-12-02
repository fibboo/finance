import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useId } from 'react';
import { useSearchParams } from 'react-router';

import { DetailsPanel } from '@/components/details-panel/details-panel';
import { LoadError } from '@/components/load-error/load-error';
import { listSkeletonKeys } from '@/components/skeleton/skeleton-keys';
import type { components } from '@/lib/api-schema';
import { CURRENCIES_LOAD_ERROR, type CurrencyMinorUnitsLoad } from '@/lib/format-money';

import { accountQueries } from '../api/account-queries';
import { classificationQueries } from '../api/classification-queries';
import {
  readAccountTypeLinkId,
  readTypeAccountLinkId,
  writeTypeAccount,
} from '../api/selected-account-type';
import { readAccountCountText } from './account-count';
import { AccountRow } from './account-row';
import { AccountRowSkeleton } from './account-row-skeleton';
import styles from './account-type-details.module.css';

type AccountTypeBalance = components['schemas']['AccountTypeBalance'];

const LOAD_ERROR_MESSAGE = 'Account type could not be loaded.';
const ACCOUNTS_LOAD_ERROR_MESSAGE = 'Accounts could not be loaded.';
const ACCOUNT_SKELETON_COUNT = 2;
const CHEVRON_ICON_PATH = 'm6 9 6 6 6-6';

type AccountTypeDetailsProps = Readonly<{
  typeId: string | undefined;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  isShownByDefault: boolean;
  isExpanded: boolean;
  renderBalance: ((typeBalance: Readonly<AccountTypeBalance>) => ReactNode) | undefined;
  onExpandedChange: (isExpanded: boolean) => void;
  onChoose: () => void;
  onClose: () => void;
}>;

type TypeAccountsProps = Readonly<{
  typeId: string;
  typeName: string;
  isEnabled: boolean;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
}>;

function TypeAccounts({
  typeId,
  typeName,
  isEnabled,
  baseCurrency,
  currencyMinorUnitsLoad,
}: TypeAccountsProps) {
  const [searchParams] = useSearchParams();
  const accountsQuery = useQuery({
    ...accountQueries.allPages({
      kinds: ['ASSET'],
      classification_ids: [typeId],
      order: 'recent_use',
    }),
    enabled: isEnabled,
  });
  const accountsLabel = `Accounts in ${typeName}`;
  if (currencyMinorUnitsLoad.status === 'error') {
    return <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />;
  }

  if (accountsQuery.isError && accountsQuery.data === undefined) {
    return (
      <LoadError
        message={ACCOUNTS_LOAD_ERROR_MESSAGE}
        onRetry={() => {
          void accountsQuery.refetch();
        }}
      />
    );
  }

  if (accountsQuery.data === undefined || currencyMinorUnitsLoad.status === 'pending') {
    return (
      <ul className={styles['accounts']} aria-label={accountsLabel} aria-busy="true">
        {listSkeletonKeys(ACCOUNT_SKELETON_COUNT).map((key) => (
          <AccountRowSkeleton key={key} />
        ))}
      </ul>
    );
  }

  const accounts = accountsQuery.data.flatMap((account) =>
    account.currency === null ? [] : [{ ...account, currency: account.currency }],
  );
  return (
    <ul className={styles['accounts']} aria-label={accountsLabel}>
      {accounts.map((account) => (
        <AccountRow
          key={account.id}
          account={account}
          baseCurrency={baseCurrency}
          currencyMinorUnits={currencyMinorUnitsLoad.currencyMinorUnits}
          typeLabel={undefined}
          linkId={readTypeAccountLinkId(account.id)}
          to={{
            search: writeTypeAccount({
              searchParams,
              accountTypeId: typeId,
              accountId: account.id,
            }).toString(),
          }}
          isSelected={false}
          isShownByDefault={false}
          arrowKeySelection={undefined}
        />
      ))}
    </ul>
  );
}

export function AccountTypeDetails({
  typeId,
  baseCurrency,
  currencyMinorUnitsLoad,
  isShownByDefault,
  isExpanded,
  renderBalance,
  onExpandedChange,
  onChoose,
  onClose,
}: AccountTypeDetailsProps) {
  const summaryQuery = useQuery(accountQueries.summary({}));
  const classificationsQuery = useQuery(classificationQueries.list('MONEY_ACCOUNT'));
  const accountsId = useId();
  const typeBalance = summaryQuery.data?.types.find((type) => type.classification_id === typeId);
  const name = classificationsQuery.data?.find(
    (classification) => classification.id === typeId,
  )?.name;
  const isTypeMissing =
    typeId !== undefined &&
    summaryQuery.data !== undefined &&
    classificationsQuery.data !== undefined &&
    (typeBalance === undefined || name === undefined);
  const isCurrenciesFailed = currencyMinorUnitsLoad.status === 'error';
  return (
    <DetailsPanel
      label="Account type details"
      isLoaded={typeBalance !== undefined && name !== undefined && renderBalance !== undefined}
      isError={
        summaryQuery.isError || classificationsQuery.isError || isTypeMissing || isCurrenciesFailed
      }
      isFetching={summaryQuery.isFetching || classificationsQuery.isFetching}
      isReplacing={false}
      isShownByDefault={isShownByDefault}
      isKeptOpenOnDesktop
      errorMessage={isCurrenciesFailed ? CURRENCIES_LOAD_ERROR : LOAD_ERROR_MESSAGE}
      returnFocusId={readAccountTypeLinkId(typeId ?? '')}
      arrowKeyList={undefined}
      back={undefined}
      onRetry={() => {
        if (currencyMinorUnitsLoad.status === 'error') {
          currencyMinorUnitsLoad.retry();
        }

        void summaryQuery.refetch();
        void classificationsQuery.refetch();
      }}
      onClose={onClose}
      onChoose={onChoose}
      renderSkeleton={undefined}
      renderContent={(closeButton) =>
        typeId !== undefined &&
        typeBalance !== undefined &&
        name !== undefined &&
        renderBalance !== undefined && (
          <div className={styles['typeDetails']}>
            <header className={styles['header']} data-sheet-drag-area>
              <div className={styles['identity']}>
                <span className={styles['eyebrow']}>Account type · {baseCurrency}</span>
                <h2 className={styles['name']}>{name}</h2>
              </div>
              <span className={styles['count']}>
                {readAccountCountText(typeBalance.account_count)}
              </span>
              {closeButton}
            </header>
            {renderBalance(typeBalance)}
            <section className={isExpanded ? styles['disclosure'] : styles['closedDisclosure']}>
              <button
                type="button"
                className={styles['toggle']}
                aria-expanded={isExpanded}
                aria-controls={accountsId}
                onClick={() => {
                  onExpandedChange(!isExpanded);
                }}
              >
                {isExpanded
                  ? 'Hide accounts'
                  : `Show ${readAccountCountText(typeBalance.account_count)}`}
                <svg className={styles['chevron']} aria-hidden="true" viewBox="0 0 24 24">
                  <path d={CHEVRON_ICON_PATH} />
                </svg>
              </button>
              <div id={accountsId} className={styles['body']} inert={!isExpanded}>
                <div className={styles['inner']}>
                  <TypeAccounts
                    typeId={typeId}
                    typeName={name}
                    isEnabled={isExpanded}
                    baseCurrency={baseCurrency}
                    currencyMinorUnitsLoad={currencyMinorUnitsLoad}
                  />
                </div>
              </div>
            </section>
          </div>
        )
      }
    />
  );
}
