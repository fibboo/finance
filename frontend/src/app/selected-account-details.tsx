import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

import type { DetailsBack } from '@/components/details-panel/details-panel';
import { focusReturnTarget } from '@/components/details-panel/focus-return';
import { Sheet } from '@/components/sheet/sheet';

import { accountQueries } from '@/features/accounts/api/account-queries';
import { ACCOUNT_SEARCH_FIELD_ID } from '@/features/accounts/api/account-search';
import {
  type ListedAccountRow,
  readAccountLinkId,
  readListedAccountRow,
  readSelectedAccountId,
  writeSelectedAccount,
} from '@/features/accounts/api/selected-account';
import {
  AccountDetails,
  type AccountDetailsForm,
} from '@/features/accounts/components/account-details';
import { CategoryForm } from '@/features/accounts/components/category-form';
import { IncomeSourceForm } from '@/features/accounts/components/income-source-form';
import { MoneyAccountForm } from '@/features/accounts/components/money-account-form';
import { RestoreForm } from '@/features/accounts/components/restore-form';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { summaryQueries } from '@/features/summary/api/summary-queries';
import { writeNewAdjustment } from '@/features/transactions/api/new-transaction';
import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import { isMoneyAccountKind } from '@/lib/account-kinds';
import { ApiError, NOT_FOUND_STATUS } from '@/lib/api-error';
import { revealHorizontally } from '@/lib/reveal-horizontally';
import type { components } from '@/lib/api-schema';

import { readTransactionsLink } from './transactions-link';
import { useAccountOptionChoices } from './use-account-option-choices';
import { useCurrencyMinorUnits } from './use-currency-minor-units';

type Account = components['schemas']['Account'];
type DictionaryItem = components['schemas']['DictionaryItem'];
type AccountingDictionaries = components['schemas']['AccountingDictionaries'];

const EDIT_SHEET_LABELS = {
  ASSET: 'Edit account',
  EXPENSE: 'Edit category',
  INCOME: 'Edit income source',
} as const;

const RESTORED_ENTITY_NAMES = {
  ASSET: 'account',
  EXPENSE: 'category',
  INCOME: 'income source',
} as const;

export type OpenedAccountParams = Readonly<{
  back: DetailsBack;
  writeAccount: (
    options: Readonly<{ searchParams: URLSearchParams; accountId: string | undefined }>,
  ) => URLSearchParams;
  writeClosed: (searchParams: URLSearchParams) => URLSearchParams;
}>;

type ShownAccount =
  | Readonly<{
      kind: 'selected';
      defaultAccountId: string | undefined;
      isDefaultAccountPending: boolean;
      isParamIgnored: boolean;
    }>
  | Readonly<{ kind: 'default'; accountId: string | undefined; isAccountPending: boolean }>
  | (OpenedAccountParams & Readonly<{ kind: 'opened'; accountId: string }>);

type SelectedAccountDetailsProps = Readonly<{
  form: AccountDetailsForm;
  baseCurrency: string;
  accountCount: number | undefined;
  shownAccount: ShownAccount;
  isKeptOpenOnDesktop: boolean;
  isMoneyAccountOnly: boolean;
}>;

type SelectedAccountProps = Readonly<{
  form: AccountDetailsForm;
  accountId: string | undefined;
  isShownByDefault: boolean;
  isKeptOpenOnDesktop: boolean;
  isMoneyAccountOnly: boolean;
  isChoiceWritten: boolean;
  opened: OpenedAccountParams | undefined;
  baseCurrency: string;
  isOnlyAccount: boolean;
  dictionaries: AccountingDictionaries | undefined;
}>;

type AccountFormProps = Readonly<{
  account: Readonly<Account>;
  baseCurrency: string;
  categoryPurposes: readonly DictionaryItem[];
  currencies: readonly DictionaryItem[];
  onSaved: () => void;
  onBack: () => void;
}>;

function AccountForm({
  account,
  baseCurrency,
  categoryPurposes,
  currencies,
  onSaved,
  onBack,
}: AccountFormProps) {
  const relatedQueryKeys = [
    transactionQueries.feeds().queryKey,
    transactionQueries.details().queryKey,
  ];
  if (account.kind === 'EXPENSE') {
    return (
      <CategoryForm
        mode={{
          kind: 'edit',
          category: account,
          relatedQueryKeys: [...relatedQueryKeys, summaryQueries.current().queryKey],
          onSaved,
        }}
        categoryPurposes={categoryPurposes}
        onBack={onBack}
      />
    );
  }

  if (account.kind === 'INCOME') {
    return (
      <IncomeSourceForm
        mode={{ kind: 'edit', incomeSource: account, relatedQueryKeys, onSaved }}
        onBack={onBack}
      />
    );
  }

  return (
    <MoneyAccountForm
      mode={{ kind: 'edit', account, relatedQueryKeys, onSaved }}
      currencies={currencies}
      baseCurrency={baseCurrency}
      onBack={onBack}
    />
  );
}

function readShownAccountLoad({
  shownAccount,
  selectedAccountId,
}: Readonly<{
  shownAccount: ShownAccount;
  selectedAccountId: string | undefined;
}>): Readonly<{ accountId: string | undefined; isPending: boolean }> {
  switch (shownAccount.kind) {
    case 'opened': {
      const openedAccountLoad = { accountId: shownAccount.accountId, isPending: false };
      return openedAccountLoad;
    }
    case 'default': {
      const defaultAccountLoad = {
        accountId: shownAccount.accountId,
        isPending: shownAccount.isAccountPending,
      };
      return defaultAccountLoad;
    }
    case 'selected': {
      const selectedAccountLoad = {
        accountId: selectedAccountId ?? shownAccount.defaultAccountId,
        isPending: shownAccount.isDefaultAccountPending,
      };
      return selectedAccountLoad;
    }
  }
}

function writeShownAccount({
  searchParams,
  accountId,
  opened,
}: Readonly<{
  searchParams: URLSearchParams;
  accountId: string | undefined;
  opened: OpenedAccountParams | undefined;
}>): URLSearchParams {
  const shownSearchParams =
    opened === undefined
      ? writeSelectedAccount({ searchParams, accountId })
      : opened.writeAccount({ searchParams, accountId });
  return shownSearchParams;
}

function SelectedAccount({
  form,
  accountId,
  isShownByDefault,
  isKeptOpenOnDesktop,
  isMoneyAccountOnly,
  isChoiceWritten,
  opened,
  baseCurrency,
  isOnlyAccount,
  dictionaries,
}: SelectedAccountProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [editedAccountId, setEditedAccountId] = useState<string | undefined>(undefined);
  const [renamedAccountId, setRenamedAccountId] = useState<string | undefined>(undefined);
  const [renamedListedRow, setRenamedListedRow] = useState<ListedAccountRow | undefined>(undefined);
  const transactionsLinkId = useId();
  const currencyMinorUnitsLoad = useCurrencyMinorUnits();
  const isDesktop = useIsDesktop();
  const isEditing = accountId !== undefined && editedAccountId === accountId;
  if (editedAccountId !== undefined && !isEditing) {
    setEditedAccountId(undefined);
  }

  const isRenaming = accountId !== undefined && renamedAccountId === accountId;
  if (renamedAccountId !== undefined && !isRenaming) {
    setRenamedAccountId(undefined);
  }

  const { data: account, error } = useQuery({
    ...accountQueries.detail(accountId ?? ''),
    enabled: accountId !== undefined,
  });
  const accountOptionChoices = useAccountOptionChoices({
    dictionaries,
    isEnabled: account !== undefined,
    hasCategories: account?.kind === 'EXPENSE',
    isFailureThrown: false,
  });
  const isOpened = opened !== undefined;
  const isAccountRevealEnabled = !isOpened && isChoiceWritten && (isDesktop || !isShownByDefault);
  useEffect(() => {
    if (isAccountRevealEnabled && accountId !== undefined) {
      revealHorizontally(document.getElementById(readAccountLinkId(accountId)));
    }
  }, [accountId, isAccountRevealEnabled]);
  const isNotFound = error instanceof ApiError && error.status === NOT_FOUND_STATUS;
  const isUnavailable =
    isNotFound ||
    account?.kind === 'EQUITY' ||
    (isMoneyAccountOnly && account !== undefined && !isMoneyAccountKind(account.kind));
  if (isUnavailable && isShownByDefault) {
    return null;
  }

  if (isUnavailable) {
    return (
      <Navigate
        to={{
          search: writeShownAccount({ searchParams, accountId: undefined, opened }).toString(),
        }}
        replace
      />
    );
  }

  const relatedQueryKeys = [
    summaryQueries.current().queryKey,
    transactionQueries.feeds().queryKey,
    transactionQueries.details().queryKey,
  ];

  function closeEditForm() {
    setEditedAccountId(undefined);
  }

  function closeRestoreForm() {
    setRenamedAccountId(undefined);
  }

  function focusTransactionsLink() {
    requestAnimationFrame(() => {
      document.getElementById(transactionsLinkId)?.focus();
    });
  }

  function dropSelectedAccount({ isReplaced }: Readonly<{ isReplaced: boolean }>) {
    if (!isChoiceWritten) {
      return;
    }

    setSearchParams(writeShownAccount({ searchParams, accountId: undefined, opened }), {
      preventScrollReset: true,
      replace: isReplaced,
    });
  }

  function finishRestore(listedRow: ListedAccountRow | undefined) {
    if (listedRow === undefined || isOpened) {
      focusTransactionsLink();
      return;
    }

    dropSelectedAccount({ isReplaced: true });
    focusReturnTarget(listedRow.neighbourLinkId ?? ACCOUNT_SEARCH_FIELD_ID);
  }

  return (
    <>
      <AccountDetails
        form={form}
        accountId={accountId}
        baseCurrency={baseCurrency}
        currencyMinorUnitsLoad={currencyMinorUnitsLoad}
        dictionaries={dictionaries}
        accountOptionChoices={accountOptionChoices}
        readAdjustBalanceLink={(shownAccount) => ({
          search: writeNewAdjustment({ searchParams, accountId: shownAccount.id }).toString(),
        })}
        readTransactionsLink={readTransactionsLink}
        transactionsLinkId={transactionsLinkId}
        isOnlyAccount={isOnlyAccount}
        relatedQueryKeys={relatedQueryKeys}
        isShownByDefault={isShownByDefault}
        isKeptOpenOnDesktop={isKeptOpenOnDesktop}
        back={opened?.back}
        onEdit={() => {
          setEditedAccountId(accountId);
        }}
        onDeleted={() => {
          dropSelectedAccount({ isReplaced: true });
        }}
        onStatusChanged={focusTransactionsLink}
        onRestored={finishRestore}
        onRestoreNameTaken={() => {
          setRenamedAccountId(accountId);
          setRenamedListedRow(
            accountId === undefined ? undefined : readListedAccountRow(accountId),
          );
        }}
        onClose={() => {
          if (opened !== undefined) {
            setSearchParams(opened.writeClosed(searchParams), { preventScrollReset: true });
          } else {
            dropSelectedAccount({ isReplaced: false });
          }
        }}
        onChoose={() => {
          if (accountId === undefined || !isChoiceWritten) {
            return;
          }

          setSearchParams(writeShownAccount({ searchParams, accountId, opened }), {
            preventScrollReset: true,
            replace: true,
          });
        }}
      />
      {isEditing &&
        account !== undefined &&
        dictionaries !== undefined &&
        account.kind !== 'EQUITY' && (
          <Sheet label={EDIT_SHEET_LABELS[account.kind]} onClose={closeEditForm}>
            <AccountForm
              account={account}
              baseCurrency={baseCurrency}
              categoryPurposes={dictionaries.category_purposes ?? []}
              currencies={dictionaries.currencies}
              onSaved={() => {
                setEditedAccountId((openAccountId) =>
                  openAccountId === accountId ? undefined : openAccountId,
                );
              }}
              onBack={closeEditForm}
            />
          </Sheet>
        )}
      {isRenaming && account?.status === 'DELETED' && account.kind !== 'EQUITY' && (
        <Sheet label={`Restore ${RESTORED_ENTITY_NAMES[account.kind]}`} onClose={closeRestoreForm}>
          <RestoreForm
            account={account}
            entityName={RESTORED_ENTITY_NAMES[account.kind]}
            relatedQueryKeys={relatedQueryKeys}
            onRestored={() => {
              closeRestoreForm();
              finishRestore(renamedListedRow);
            }}
            onBack={closeRestoreForm}
          />
        </Sheet>
      )}
    </>
  );
}

export function SelectedAccountDetails({
  form,
  baseCurrency,
  accountCount,
  shownAccount,
  isKeptOpenOnDesktop,
  isMoneyAccountOnly,
}: SelectedAccountDetailsProps) {
  const [searchParams] = useSearchParams();
  const selectedAccountId =
    shownAccount.kind === 'selected' && !shownAccount.isParamIgnored
      ? readSelectedAccountId(searchParams)
      : undefined;
  const shownAccountLoad = readShownAccountLoad({ shownAccount, selectedAccountId });
  const accountId = shownAccountLoad.accountId;
  const isShownByDefault =
    shownAccount.kind === 'default' ||
    (shownAccount.kind === 'selected' && selectedAccountId === undefined);
  const { data: dictionaries, isError: isDictionaryFailed } = useQuery(
    dictionaryQueries.accounting(),
  );
  const isAccountPending = accountId === undefined && shownAccountLoad.isPending;
  if (isDictionaryFailed && dictionaries === undefined) {
    return null;
  }

  if (accountId === undefined && !isAccountPending) {
    return null;
  }

  return (
    <SelectedAccount
      form={form}
      accountId={accountId}
      isShownByDefault={isShownByDefault}
      isKeptOpenOnDesktop={isKeptOpenOnDesktop}
      isMoneyAccountOnly={isMoneyAccountOnly}
      isChoiceWritten={shownAccount.kind !== 'default'}
      opened={shownAccount.kind === 'opened' ? shownAccount : undefined}
      baseCurrency={baseCurrency}
      isOnlyAccount={accountCount === 1}
      dictionaries={dictionaries}
    />
  );
}
