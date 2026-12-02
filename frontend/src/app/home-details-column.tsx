import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Navigate, useSearchParams } from 'react-router';

import { accountQueries } from '@/features/accounts/api/account-queries';
import { classificationQueries } from '@/features/accounts/api/classification-queries';
import {
  readSelectedAccountId,
  writeSelectedAccount,
} from '@/features/accounts/api/selected-account';
import {
  readTypeAccountLinkId,
  writeSelectedAccountType,
  writeTypeAccount,
} from '@/features/accounts/api/selected-account-type';
import { AccountTypeDetails } from '@/features/accounts/components/account-type-details';
import { AccountBalanceSummary } from '@/features/summary/components/account-balance-summary';
import { type CurrencyMinorUnitsLoad, readMinorUnits } from '@/lib/format-money';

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

type LinkedAccountRedirectProps = Readonly<{ accountId: string }>;

function LinkedAccountRedirect({ accountId }: LinkedAccountRedirectProps) {
  const [searchParams] = useSearchParams();
  const { data: account, isError } = useQuery(accountQueries.detail(accountId));
  if (account === undefined && !isError) {
    return null;
  }

  const unlinkedSearchParams = writeSelectedAccount({ searchParams, accountId: undefined });
  const typeId = account?.kind === 'ASSET' ? account.classification_id : null;
  const redirectedSearchParams =
    typeId === null || typeId === undefined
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
  const [expandedTypeId, setExpandedTypeId] = useState<string | undefined>(undefined);
  const { data: summary } = useQuery(accountQueries.summary({}));
  const { data: classifications } = useQuery(classificationQueries.list('MONEY_ACCOUNT'));
  const { chosenTypeId, defaultTypeId, isDefaultTypePending, typeAccountId } = shownAccountType;
  const shownTypeId = chosenTypeId ?? defaultTypeId;
  const linkedAccountId = readSelectedAccountId(searchParams);
  if (linkedAccountId !== undefined) {
    return <LinkedAccountRedirect accountId={linkedAccountId} />;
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
        isExpanded={shownTypeId !== undefined && expandedTypeId === shownTypeId}
        renderBalance={
          currencyMinorUnitsLoad.status === 'success'
            ? (typeBalance) => (
                <AccountBalanceSummary
                  balance={typeBalance}
                  baseCurrency={baseCurrency}
                  baseMinorUnits={readMinorUnits({
                    currencyMinorUnits: currencyMinorUnitsLoad.currencyMinorUnits,
                    currency: baseCurrency,
                  })}
                  isDetailed
                />
              )
            : undefined
        }
        onExpandedChange={(isExpanded) => {
          setExpandedTypeId(isExpanded ? shownTypeId : undefined);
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
              details: <div className={styles['typeDetails']}>{typeDetails}</div>,
              isOpenedLast: chosenTypeId !== undefined,
            }
          : undefined
      }
    />
  );
}
