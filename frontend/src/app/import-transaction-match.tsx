import { useQuery } from '@tanstack/react-query';

import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import { toDateText } from '@/lib/format-date';

type ImportTransactionMatchProps = Readonly<{ id: string }>;

export function ImportTransactionMatch({ id }: ImportTransactionMatchProps) {
  const match = useQuery(transactionQueries.detail(id));
  const transaction = match.data;
  return (
    <>
      <span>Existing transaction</span>
      {match.isPending && <span role="status">Loading transaction…</span>}
      {match.isError && transaction === undefined && (
        <span>Transaction details are unavailable.</span>
      )}
      {transaction !== undefined && (
        <>
          <strong>
            {transaction.postings
              .filter(({ account }) => account.kind !== 'EQUITY')
              .map(({ account }) => account.name)
              .join(' · ')}
          </strong>
          <span>{toDateText(transaction.transaction_date)}</span>
          {transaction.comment !== null && <span>{transaction.comment}</span>}
        </>
      )}
    </>
  );
}
