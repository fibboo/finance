import { useQuery } from '@tanstack/react-query';

import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import type { components } from '@/lib/api-schema';
import { toDateText } from '@/lib/format-date';

type Transaction = components['schemas']['Transaction'];
type DictionaryItem = components['schemas']['DictionaryItem'];

type ImportTransactionMatchProps = Readonly<{
  id: string;
  transactionTypes: readonly DictionaryItem[];
}>;

function readMovedPostings(transaction: Readonly<Transaction>): Transaction['postings'] {
  const postings = transaction.postings
    .filter(({ account, amount }) => account.kind !== 'EQUITY' && Number(amount) !== 0)
    .toSorted((first, second) => Number(first.amount) - Number(second.amount));
  return postings;
}

function readPostingAmount(posting: Readonly<Transaction['postings'][number]>): string {
  const amount = `${posting.amount.replace(/^-/, '')} ${posting.currency}`;
  return amount;
}

export function ImportTransactionMatch({ id, transactionTypes }: ImportTransactionMatchProps) {
  const match = useQuery(transactionQueries.detail(id));
  const transaction = match.data;
  const postings = transaction === undefined ? [] : readMovedPostings(transaction);
  const amounts = [...new Set(postings.map(readPostingAmount))].join(' → ');
  const typeLabel = transactionTypes.find(
    ({ key }) => key === transaction?.transaction_type,
  )?.label;
  return (
    <>
      <span>
        {['Existing transaction', typeLabel].filter((value) => value !== undefined).join(' · ')}
      </span>
      {match.isPending && <span role="status">Loading transaction…</span>}
      {match.isError && transaction === undefined && (
        <span>Transaction details are unavailable.</span>
      )}
      {transaction !== undefined && (
        <>
          <strong>{postings.map(({ account }) => account.name).join(' → ')}</strong>
          <span>{[toDateText(transaction.transaction_date), amounts].join(' · ')}</span>
          {transaction.location !== null && <span>{transaction.location.name}</span>}
          {transaction.comment !== null && <span>{transaction.comment}</span>}
        </>
      )}
    </>
  );
}
