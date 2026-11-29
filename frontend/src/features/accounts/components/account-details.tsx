import { keepPreviousData, type QueryKey, useQuery } from '@tanstack/react-query';
import type { To } from 'react-router';

import { DetailDescription } from '@/components/details-panel/detail-description';
import { type DetailsBack, DetailsPanel } from '@/components/details-panel/details-panel';
import { LoadError } from '@/components/load-error/load-error';
import { isMoneyAccountKind } from '@/lib/account-kinds';
import type { AccountOptionChoices } from '@/lib/account-option-metadata';
import type { components } from '@/lib/api-schema';
import {
  CURRENCIES_LOAD_ERROR,
  type CurrencyMinorUnitsLoad,
  readMinorUnits,
} from '@/lib/format-money';

import { accountQueries } from '../api/account-queries';
import { type ListedAccountRow, readAccountLinkId } from '../api/selected-account';
import { AccountActions } from './account-actions';
import { AccountBalance } from './account-balance';
import styles from './account-details.module.css';
import { AccountOverview } from './account-overview';
import { AccountOverviewSkeleton } from './account-overview-skeleton';
import { AccountSummarySkeleton } from './account-summary-skeleton';
import { DeleteAccount } from './delete-account';
import { RestoreAccount } from './restore-account';

type Account = components['schemas']['Account'];
type AccountingDictionaries = components['schemas']['AccountingDictionaries'];

export type AccountDetailsForm = 'panel' | 'compact-panel' | 'summary';

const LOAD_ERROR_MESSAGE = "Couldn't load the account";

type AccountDetailsProps = Readonly<{
  form: AccountDetailsForm;
  accountId: string | undefined;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  dictionaries: AccountingDictionaries | undefined;
  accountOptionChoices: AccountOptionChoices;
  readAdjustBalanceLink: (account: Readonly<Account>) => To;
  readTransactionsLink: (account: Readonly<Account>) => To;
  transactionsLinkId: string;
  isOnlyAccount: boolean;
  relatedQueryKeys: readonly QueryKey[];
  isShownByDefault: boolean;
  isKeptOpenOnDesktop: boolean;
  back: DetailsBack | undefined;
  onEdit: () => void;
  onDeleted: () => void;
  onStatusChanged: () => void;
  onRestored: (listedRow: ListedAccountRow | undefined) => void;
  onRestoreNameTaken: () => void;
  onClose: () => void;
  onChoose: () => void;
}>;

export function AccountDetails({
  form,
  accountId,
  baseCurrency,
  currencyMinorUnitsLoad,
  dictionaries,
  accountOptionChoices,
  readAdjustBalanceLink,
  readTransactionsLink,
  transactionsLinkId,
  isOnlyAccount,
  relatedQueryKeys,
  isShownByDefault,
  isKeptOpenOnDesktop,
  back,
  onEdit,
  onDeleted,
  onStatusChanged,
  onRestored,
  onRestoreNameTaken,
  onClose,
  onChoose,
}: AccountDetailsProps) {
  const {
    data: account,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...accountQueries.detail(accountId ?? ''),
    enabled: accountId !== undefined,
    placeholderData: keepPreviousData,
  });

  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const isCurrenciesFailed = currencyMinorUnitsLoad.status === 'error';

  function retry() {
    if (isError) {
      void refetch();
    }

    if (currencyMinorUnitsLoad.status === 'error') {
      currencyMinorUnitsLoad.retry();
    }
  }

  const statusAction =
    account === undefined || currencyMinorUnits === undefined ? undefined : account.status ===
      'DELETED' ? (
      <RestoreAccount
        key={account.id}
        accountId={account.id}
        relatedQueryKeys={relatedQueryKeys}
        onRestored={onRestored}
        onNameTaken={onRestoreNameTaken}
      />
    ) : (
      <DeleteAccount
        key={account.id}
        account={account}
        currency={account.currency ?? baseCurrency}
        minorUnits={readMinorUnits({
          currencyMinorUnits,
          currency: account.currency ?? baseCurrency,
        })}
        isOnlyAccount={isOnlyAccount}
        relatedQueryKeys={relatedQueryKeys}
        onDeleted={isMoneyAccountKind(account.kind) ? onDeleted : onStatusChanged}
      />
    );
  if (form === 'summary') {
    if (account === undefined || currencyMinorUnits === undefined) {
      return (isError && !isFetching) || isCurrenciesFailed ? (
        <LoadError message={isError ? LOAD_ERROR_MESSAGE : CURRENCIES_LOAD_ERROR} onRetry={retry} />
      ) : (
        <AccountSummarySkeleton />
      );
    }

    return (
      <div className={`${styles['summary'] ?? ''} ${styles['squareActions'] ?? ''}`}>
        <AccountBalance
          account={account}
          baseCurrency={baseCurrency}
          currencyMinorUnits={currencyMinorUnits}
          isInline
        />
        {account.description !== undefined &&
          account.description !== null &&
          account.description !== '' && (
            <DetailDescription key={account.id} description={account.description} />
          )}
        <AccountActions
          account={account}
          adjustBalanceLink={readAdjustBalanceLink(account)}
          transactionsLink={readTransactionsLink(account)}
          transactionsLinkId={transactionsLinkId}
          statusAction={statusAction}
          onEdit={onEdit}
        />
      </div>
    );
  }

  return (
    <DetailsPanel
      label="Account details"
      isLoaded={
        account !== undefined && dictionaries !== undefined && currencyMinorUnits !== undefined
      }
      isError={isError || isCurrenciesFailed}
      isFetching={isFetching}
      isReplacing={isPlaceholderData}
      isShownByDefault={isShownByDefault}
      isKeptOpenOnDesktop={isKeptOpenOnDesktop}
      errorMessage={isError ? LOAD_ERROR_MESSAGE : CURRENCIES_LOAD_ERROR}
      returnFocusId={readAccountLinkId(accountId ?? '')}
      arrowKeyList={undefined}
      back={back}
      onRetry={retry}
      onClose={onClose}
      onChoose={onChoose}
      renderSkeleton={(closeButton) => (
        <AccountOverviewSkeleton
          isCompact={form === 'compact-panel'}
          isMoneyAccount={account === undefined || isMoneyAccountKind(account.kind)}
          closeButton={closeButton}
        />
      )}
      renderContent={(closeButton) =>
        account !== undefined &&
        dictionaries !== undefined &&
        currencyMinorUnits !== undefined && (
          <AccountOverview
            isCompact={form === 'compact-panel'}
            account={account}
            baseCurrency={baseCurrency}
            currencyMinorUnits={currencyMinorUnits}
            accountOptionChoices={accountOptionChoices}
            adjustBalanceLink={readAdjustBalanceLink(account)}
            transactionsLink={readTransactionsLink(account)}
            transactionsLinkId={transactionsLinkId}
            closeButton={closeButton}
            statusAction={statusAction}
            onEdit={onEdit}
          />
        )
      }
    />
  );
}
