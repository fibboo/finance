import { type QueryKey, useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';

import { ActionButton } from '@/components/action-button/action-button';
import { DELETE_ICON_PATH } from '@/components/action-button/action-icons';
import { DeleteConfirmation } from '@/components/delete-confirmation/delete-confirmation';
import { focusReturnTarget } from '@/components/details-panel/focus-return';
import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import { readNeighbourTransactionLinkId, readTransactionLinkId } from '../api/selected-transaction';
import { transactionMutations } from '../api/transaction-mutations';
import { transactionQueries } from '../api/transaction-queries';
import {
  formatAccountList,
  readAccountNames,
  readDeletedMoneyAccountNames,
  readPlainText,
  readTransactionView,
} from './transaction-view';

type Transaction = components['schemas']['Transaction'];
type DictionaryItem = components['schemas']['DictionaryItem'];

function readConfirmationText({
  transaction,
  transactionTypes,
  currencyMinorUnits,
}: Readonly<{
  transaction: Readonly<Transaction>;
  transactionTypes: readonly DictionaryItem[];
  currencyMinorUnits: CurrencyMinorUnits;
}>): string {
  const view = readTransactionView({ transaction, transactionTypes });
  const amount = formatMoney({
    amount: view.amount,
    currency: view.currency,
    minorUnits: readMinorUnits({ currencyMinorUnits, currency: view.currency }),
    signDisplay: view.signDisplay,
  });
  const accountNames = readAccountNames(
    transaction.postings.filter((posting) => posting.account.kind !== 'EQUITY'),
  );
  const balances =
    accountNames.length === 1
      ? `The balance of ${formatAccountList(accountNames)} is`
      : `The balances of ${formatAccountList(accountNames)} are`;
  const confirmationText = `${readPlainText(view.title)}, ${amount} on ${toDateText(transaction.transaction_date)}. ${balances} recalculated. This can't be undone.`;
  return confirmationText;
}

function readBlockingHint(transaction: Readonly<Transaction>): string | undefined {
  const deletedAccountNames = readDeletedMoneyAccountNames(transaction);
  const blockingHint =
    deletedAccountNames.length === 0
      ? undefined
      : `${formatAccountList(deletedAccountNames)} ${deletedAccountNames.length === 1 ? 'is' : 'are'} deleted.`;
  return blockingHint;
}

type DeleteTransactionProps = Readonly<{
  transaction: Readonly<Transaction>;
  transactionTypes: readonly DictionaryItem[];
  currencyMinorUnits: CurrencyMinorUnits;
  relatedQueryKeys: readonly QueryKey[];
  onDeleted: () => void;
}>;

export function DeleteTransaction({
  transaction,
  transactionTypes,
  currencyMinorUnits,
  relatedQueryKeys,
  onDeleted,
}: DeleteTransactionProps) {
  const [isConfirming, setIsConfirming] = useState(false);
  const queryClient = useQueryClient();
  const { mutate, isPending } = useMutation(transactionMutations.delete(relatedQueryKeys));
  const buttonId = useId();

  function cancel() {
    setIsConfirming(false);
    document.getElementById(buttonId)?.focus();
  }

  return (
    <>
      <ActionButton
        id={buttonId}
        label="Delete transaction"
        iconPath={DELETE_ICON_PATH}
        isDanger
        action={{
          kind: 'button',
          blockingHint: readBlockingHint(transaction),
          onClick: () => {
            setIsConfirming(true);
          },
        }}
      />
      {isConfirming && (
        <DeleteConfirmation
          title="Delete this transaction?"
          text={readConfirmationText({ transaction, transactionTypes, currencyMinorUnits })}
          isPending={isPending}
          onCancel={cancel}
          onConfirm={() => {
            const neighbourLinkId = readNeighbourTransactionLinkId(transaction.id);
            mutate(transaction, {
              onSuccess: () => {
                onDeleted();
                queryClient.removeQueries({
                  queryKey: transactionQueries.detail(transaction.id).queryKey,
                });
                focusReturnTarget(neighbourLinkId ?? readTransactionLinkId(transaction.id));
              },
            });
          }}
        />
      )}
    </>
  );
}
