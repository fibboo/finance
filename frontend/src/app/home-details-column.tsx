import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';

import { accountQueries } from '@/features/accounts/api/account-queries';
import { classificationQueries } from '@/features/accounts/api/classification-queries';
import {
  readSelectedAccountId,
  SELECTED_ACCOUNT_PARAM,
  writeSelectedAccount,
} from '@/features/accounts/api/selected-account';
import {
  readSelectedAccountTypeId,
  readTypeAccountLinkId,
  SELECTED_ACCOUNT_TYPE_PARAM,
  writeSelectedAccountType,
  writeTypeAccount,
} from '@/features/accounts/api/selected-account-type';
import { AccountTypeDetails } from '@/features/accounts/components/account-type-details';
import {
  readSelectedTransactionId,
  SELECTED_TRANSACTION_PARAM,
} from '@/features/transactions/api/selected-transaction';
import { useHasEntryColumn, useIsDesktop } from '@/hooks/use-is-desktop';
import type { CurrencyMinorUnitsLoad } from '@/lib/format-money';

import { readBalanceRenderer } from './balance-renderer';
import { DetailsColumn } from './details-column';
import styles from './home-details-column.module.css';
import { SelectedAccountDetails } from './selected-account-details';
import type { ShownAccountType } from './use-shown-account-type';

const TYPE_BACK_LABEL = 'Account type';

type HomeDetailsColumnProps = Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  defaultTransactionId: string | undefined;
  isDefaultTransactionPending: boolean;
  shownAccountType: ShownAccountType;
}>;

function readIsOpenedBeforeTransaction({
  searchParams,
  param,
}: Readonly<{ searchParams: URLSearchParams; param: string }>): boolean {
  const keys = [...searchParams.keys()];
  const isOpenedBeforeTransaction =
    readSelectedTransactionId(searchParams) !== undefined &&
    keys.includes(param) &&
    keys.indexOf(param) < keys.indexOf(SELECTED_TRANSACTION_PARAM);
  return isOpenedBeforeTransaction;
}

type TypeDisclosure = Readonly<{ typeId: string; isExpanded: boolean }>;

type LinkedAccountRedirectProps = Readonly<{ accountId: string }>;

function LinkedAccountRedirect({ accountId }: LinkedAccountRedirectProps) {
  const [searchParams] = useSearchParams();
  const { data: account, isError } = useQuery(accountQueries.detail(accountId));
  if (account === undefined && !isError) {
    return null;
  }

  const unlinkedSearchParams = writeSelectedAccount({ searchParams, accountId: undefined });
  const typeId = account?.kind === 'ASSET' ? account.classification_id : null;
  const isTransactionOpenedLast = readIsOpenedBeforeTransaction({
    searchParams,
    param: SELECTED_ACCOUNT_PARAM,
  });
  const redirectedSearchParams =
    typeId === null || typeId === undefined || isTransactionOpenedLast
      ? unlinkedSearchParams
      : writeTypeAccount({ searchParams: unlinkedSearchParams, accountTypeId: typeId, accountId });
  return <Navigate to={{ search: redirectedSearchParams.toString() }} replace />;
}

export function HomeDetailsColumn({
  baseCurrency,
  currencyMinorUnitsLoad,
  defaultTransactionId,
  isDefaultTransactionPending,
  shownAccountType,
}: HomeDetailsColumnProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const locationState: unknown = useLocation().state;
  const isDesktop = useIsDesktop();
  const isTypeBeside = useHasEntryColumn();
  const [typeDisclosure, setTypeDisclosure] = useState<TypeDisclosure | undefined>(undefined);
  const { data: summary } = useQuery(accountQueries.summary({}));
  const { data: classifications } = useQuery(classificationQueries.list('MONEY_ACCOUNT'));
  const { chosenTypeId, defaultTypeId, isDefaultTypePending, typeAccountId } = shownAccountType;
  const shownTypeId = chosenTypeId ?? defaultTypeId;
  const linkedAccountId = readSelectedAccountId(searchParams);
  if (linkedAccountId !== undefined) {
    return <LinkedAccountRedirect accountId={linkedAccountId} />;
  }

  const isTypeReplacedByTransaction =
    readSelectedAccountTypeId(searchParams) !== undefined &&
    readIsOpenedBeforeTransaction({ searchParams, param: SELECTED_ACCOUNT_TYPE_PARAM });
  if (isTypeReplacedByTransaction) {
    return (
      <Navigate
        to={{
          search: writeSelectedAccountType({ searchParams, accountTypeId: undefined }).toString(),
        }}
        replace
        state={locationState}
      />
    );
  }

  const typeName = classifications?.find(
    (classification) => classification.id === shownTypeId,
  )?.name;
  const isTypeShown = shownTypeId !== undefined || isDefaultTypePending;
  const typeDetails =
    chosenTypeId !== undefined && typeAccountId !== undefined ? (
      <SelectedAccountDetails
        form="compact-panel"
        baseCurrency={baseCurrency}
        accountCount={summary?.total.account_count}
        shownAccount={{
          kind: 'opened',
          accountId: typeAccountId,
          back: {
            to: {
              search: writeSelectedAccountType({
                searchParams,
                accountTypeId: chosenTypeId,
              }).toString(),
            },
            label: typeName ?? TYPE_BACK_LABEL,
            returnFocusId: readTypeAccountLinkId(typeAccountId),
          },
          writeAccount: ({ searchParams: shownSearchParams, accountId }) =>
            writeTypeAccount({
              searchParams: shownSearchParams,
              accountTypeId: chosenTypeId,
              accountId,
            }),
          writeClosed: (closedSearchParams) =>
            writeSelectedAccountType({
              searchParams: closedSearchParams,
              accountTypeId: undefined,
            }),
        }}
        isKeptOpenOnDesktop
        isMoneyAccountOnly
      />
    ) : (
      <AccountTypeDetails
        typeId={shownTypeId}
        baseCurrency={baseCurrency}
        currencyMinorUnitsLoad={currencyMinorUnitsLoad}
        isShownByDefault={chosenTypeId === undefined}
        isExpanded={
          typeDisclosure !== undefined && typeDisclosure.typeId === shownTypeId
            ? typeDisclosure.isExpanded
            : !isDesktop || isTypeBeside
        }
        renderBalance={readBalanceRenderer({
          baseCurrency,
          currencyMinorUnitsLoad,
          isDetailed: true,
        })}
        onExpandedChange={(isExpanded) => {
          if (shownTypeId !== undefined) {
            setTypeDisclosure({ typeId: shownTypeId, isExpanded });
          }
        }}
        onChoose={() => {
          setSearchParams(writeSelectedAccountType({ searchParams, accountTypeId: shownTypeId }), {
            preventScrollReset: true,
            replace: true,
          });
        }}
        onClose={() => {
          setSearchParams(writeSelectedAccountType({ searchParams, accountTypeId: undefined }), {
            preventScrollReset: true,
          });
        }}
      />
    );
  return (
    <DetailsColumn
      baseCurrency={baseCurrency}
      defaultTransactionId={defaultTransactionId}
      isDefaultTransactionPending={isDefaultTransactionPending}
      omittedAccountIds={undefined}
      omittedLocationIds={undefined}
      leadingDetails={
        isTypeShown
          ? {
              details: (
                <div className={isTypeBeside ? styles['typeDetailsBeside'] : styles['typeDetails']}>
                  {typeDetails}
                </div>
              ),
              isOpenedLast: chosenTypeId !== undefined,
              isBeside: isTypeBeside,
            }
          : undefined
      }
      isEntryColumnAsked={false}
    />
  );
}
