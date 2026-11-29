import { keepPreviousData, type QueryKey, useQuery } from '@tanstack/react-query';

import { DetailsPanel } from '@/components/details-panel/details-panel';
import type { AccountOptionChoices } from '@/lib/account-option-metadata';
import type { components } from '@/lib/api-schema';
import { CURRENCIES_LOAD_ERROR, type CurrencyMinorUnitsLoad } from '@/lib/format-money';

import { readTransactionLinkId } from '../api/selected-transaction';
import { transactionQueries } from '../api/transaction-queries';
import { DeleteTransaction } from './delete-transaction';
import { EditTransaction } from './edit-transaction';
import { TRANSACTION_ARROW_KEY_LIST } from './transaction-arrow-keys';
import {
  EXPENSE_FRAME,
  readTransactionFrame,
  type ReadLocationLink,
  TransactionOverview,
} from './transaction-overview';
import { TransactionOverviewEmpty } from './transaction-overview-empty';
import { TransactionOverviewSkeleton } from './transaction-overview-skeleton';
import type { ReadAccountLink } from './transaction-entry-block';

type AccountingDictionaries = components['schemas']['AccountingDictionaries'];

type TransactionDetailsProps = Readonly<{
  transactionId: string | undefined;
  isTransactionPending: boolean;
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  dictionaries: AccountingDictionaries | undefined;
  accountOptionChoices: AccountOptionChoices;
  readAccountLink: ReadAccountLink;
  readLocationLink: ReadLocationLink;
  relatedQueryKeys: readonly QueryKey[];
  isShownByDefault: boolean;
  editButtonId: string;
  onEdit: () => void;
  onClose: () => void;
  onChoose: () => void;
}>;

export function TransactionDetails({
  transactionId,
  isTransactionPending,
  baseCurrency,
  currencyMinorUnitsLoad,
  dictionaries,
  accountOptionChoices,
  readAccountLink,
  readLocationLink,
  relatedQueryKeys,
  isShownByDefault,
  editButtonId,
  onEdit,
  onClose,
  onChoose,
}: TransactionDetailsProps) {
  const {
    data: transaction,
    isError,
    isFetching,
    isPlaceholderData,
    refetch,
  } = useQuery({
    ...transactionQueries.detail(transactionId ?? ''),
    enabled: transactionId !== undefined,
    placeholderData: keepPreviousData,
  });
  const isEmpty = transactionId === undefined && !isTransactionPending;
  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const isCurrenciesFailed = currencyMinorUnitsLoad.status === 'error' && !isEmpty;
  return (
    <DetailsPanel
      label="Transaction details"
      isLoaded={
        isEmpty ||
        (transaction !== undefined &&
          dictionaries !== undefined &&
          currencyMinorUnits !== undefined)
      }
      isError={isError || isCurrenciesFailed}
      isFetching={isFetching}
      isReplacing={isPlaceholderData && !isEmpty}
      isShownByDefault={isShownByDefault}
      isKeptOpenOnDesktop
      errorMessage={isError ? "Couldn't load the transaction" : CURRENCIES_LOAD_ERROR}
      returnFocusId={readTransactionLinkId(transactionId ?? '')}
      back={undefined}
      arrowKeyList={TRANSACTION_ARROW_KEY_LIST}
      onRetry={() => {
        if (isError) {
          void refetch();
        }

        if (currencyMinorUnitsLoad.status === 'error') {
          currencyMinorUnitsLoad.retry();
        }
      }}
      onClose={onClose}
      onChoose={onChoose}
      renderSkeleton={(closeButton) => (
        <TransactionOverviewSkeleton
          transactionFrame={
            transaction === undefined || dictionaries === undefined
              ? EXPENSE_FRAME
              : readTransactionFrame({
                  transaction,
                  baseCurrency,
                  transactionTypes: dictionaries.transaction_types,
                })
          }
          closeButton={closeButton}
        />
      )}
      renderContent={(closeButton) =>
        isEmpty ? (
          <TransactionOverviewEmpty closeButton={closeButton} />
        ) : (
          transaction !== undefined &&
          dictionaries !== undefined &&
          currencyMinorUnits !== undefined && (
            <TransactionOverview
              transaction={transaction}
              baseCurrency={baseCurrency}
              currencyMinorUnits={currencyMinorUnits}
              transactionTypes={dictionaries.transaction_types}
              accountOptionChoices={accountOptionChoices}
              readAccountLink={readAccountLink}
              readLocationLink={readLocationLink}
              closeButton={closeButton}
              editAction={
                <EditTransaction id={editButtonId} transaction={transaction} onEdit={onEdit} />
              }
              deleteAction={
                <DeleteTransaction
                  key={transactionId}
                  transaction={transaction}
                  transactionTypes={dictionaries.transaction_types}
                  currencyMinorUnits={currencyMinorUnits}
                  relatedQueryKeys={relatedQueryKeys}
                  onDeleted={onClose}
                />
              }
            />
          )
        )
      }
    />
  );
}
