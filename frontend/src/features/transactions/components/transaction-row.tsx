import { Link, useSearchParams } from 'react-router';

import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import { LOCATION_ICON_PATH } from '@/components/location-icon';
import type { ArrowKeySelectionProps } from '@/hooks/use-arrow-key-selection';
import { readAccountColor } from '@/lib/account-colors';
import type { components } from '@/lib/api-schema';
import { toMonthText } from '@/lib/format-date';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import {
  readSelectedTransactionId,
  readTransactionLinkId,
  writeSelectedTransaction,
} from '../api/selected-transaction';
import styles from './transaction-row.module.css';
import { TransactionTextParts } from './transaction-text-parts';
import {
  readForeignAmountsText,
  readMoneyEntryView,
  readRowRateText,
  readTransactionView,
} from './transaction-view';

type Transaction = components['schemas']['Transaction'];
type DictionaryItem = components['schemas']['DictionaryItem'];

const DETAILS_SEPARATOR = ' · ';

type TransactionRowProps = Readonly<{
  transaction: Readonly<Transaction>;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
  transactionTypes: readonly DictionaryItem[];
  isTop: boolean;
  arrowKeySelection: ArrowKeySelectionProps | undefined;
  omittedAccountIds?: readonly string[] | undefined;
  omittedLocationIds?: readonly string[] | undefined;
  dateLabel?: string | undefined;
}>;

export function TransactionRow({
  transaction,
  baseCurrency,
  currencyMinorUnits,
  transactionTypes,
  isTop,
  arrowKeySelection,
  omittedAccountIds = [],
  omittedLocationIds = [],
  dateLabel,
}: TransactionRowProps) {
  const [searchParams] = useSearchParams();
  const transactionView = readTransactionView({ transaction, transactionTypes });
  const isIncomeCost = transactionView.isIncomeCost === true;
  const moneyEntryView = readMoneyEntryView({
    view: transactionView,
    transaction,
    omittedAccountIds,
  });
  const view = moneyEntryView ?? transactionView;
  const selectedTransactionId = readSelectedTransactionId(searchParams);
  const isSelected = arrowKeySelection !== undefined && selectedTransactionId === transaction.id;
  const isShownByDefault = selectedTransactionId === undefined && isTop;
  const originalAmount = formatMoney({
    amount: view.amount,
    currency: view.currency,
    minorUnits: readMinorUnits({ currencyMinorUnits, currency: view.currency }),
    signDisplay: view.signDisplay,
  });
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  const foreignAmounts = readForeignAmountsText({
    view,
    transactionView,
    baseCurrency,
    currencyMinorUnits,
    isTransfer: transaction.transaction_type === 'TRANSFER',
  });
  const isEntryInTitle =
    transaction.transaction_type !== 'TRANSFER' &&
    view.rowTitle.some((part) => typeof part !== 'string' && omittedAccountIds.includes(part.id));
  const rowTitle = isEntryInTitle ? view.accountNames : view.rowTitle;
  const accountNames = isEntryInTitle ? [] : view.accountNames;
  const rateText = readRowRateText({ transaction, baseCurrency, transactionView, view });
  const location =
    transaction.location !== null && !omittedLocationIds.includes(transaction.location.id)
      ? transaction.location
      : undefined;
  const hasDetails = dateLabel !== undefined || accountNames.length > 0 || rateText !== undefined;
  const hasComment = transaction.comment !== null && transaction.comment !== '';
  const title = (
    <>
      <TransactionTextParts text={rowTitle} />
      {view.titleMarkedAccount !== null && (
        <>
          <span
            className={styles['titleDot']}
            style={{ color: readAccountColor(view.titleMarkedAccount) }}
            aria-hidden="true"
          />
          <TransactionTextParts text={[view.titleMarkedAccount]} />
        </>
      )}
    </>
  );
  const rowTint = isIncomeCost
    ? styles['incomeCost']
    : styles[transaction.transaction_type.toLowerCase()];
  return (
    <li
      className={`${styles['transactionRow'] ?? ''} ${rowTint ?? ''} ${isSelected ? (styles['selected'] ?? '') : ''} ${isShownByDefault ? (styles['shownByDefault'] ?? '') : ''}`}
    >
      <span
        className={styles['dot']}
        style={{ color: readAccountColor(view.markedAccount) }}
        aria-hidden="true"
      />
      <span className={styles['title']}>
        {arrowKeySelection === undefined ? (
          title
        ) : (
          <Link
            {...arrowKeySelection}
            data-shown-by-default={isShownByDefault ? '' : undefined}
            id={readTransactionLinkId(transaction.id)}
            to={{
              search: writeSelectedTransaction({
                searchParams,
                transactionId: transaction.id,
              }).toString(),
            }}
            preventScrollReset
            aria-current={isSelected ? 'true' : undefined}
            className={styles['link']}
          >
            {title}
          </Link>
        )}
        {transaction.transaction_type === 'INCOME' && transaction.income_period !== null && (
          <span className={styles['incomePeriod']}>
            {DETAILS_SEPARATOR}
            {toMonthText(transaction.income_period)}
          </span>
        )}
        {location !== undefined && (
          <span className={styles['location']}>
            <svg
              className={styles['locationIcon']}
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={LOCATION_ICON_PATH} />
            </svg>
            {location.name}
          </span>
        )}
      </span>
      <span className={view.isIncome ? styles['incomeAmount'] : styles['amount']}>
        {isIncomeCost && (
          <svg
            aria-label="Income cost"
            className={styles['incomeCostIcon']}
            role="img"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <rect x="3" y="7" width="18" height="13" rx="2" />
            <path d="M8 7V5a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2M3 13h18" />
          </svg>
        )}
        {view.baseAmount !== null ? (
          formatMoney({
            amount: view.baseAmount,
            currency: baseCurrency,
            minorUnits: baseMinorUnits,
            signDisplay: view.signDisplay,
          })
        ) : view.estimatedBaseAmount !== null ? (
          <EstimatedAmount
            amount={view.estimatedBaseAmount}
            currency={baseCurrency}
            minorUnits={baseMinorUnits}
            signDisplay={view.signDisplay}
          />
        ) : (
          <>
            {originalAmount}
            <span className="visually-hidden">, not valued yet</span>
          </>
        )}
      </span>
      <span className={styles['secondLine']}>
        <span className={styles['details']}>
          <span className={styles['detailsText']}>
            {dateLabel !== undefined && <span>{dateLabel}</span>}
            {dateLabel !== undefined &&
              (accountNames.length > 0 || rateText !== undefined) &&
              DETAILS_SEPARATOR}
            {accountNames.length > 0 && (
              <>
                <TransactionTextParts text={accountNames} />
                {rateText !== undefined && DETAILS_SEPARATOR}
              </>
            )}
            {rateText}
          </span>
          {hasComment && (
            <span className={styles['comment']}>
              {hasDetails && (
                <span className={styles['commentSeparator']}>{DETAILS_SEPARATOR}</span>
              )}
              {transaction.comment}
            </span>
          )}
        </span>
        {foreignAmounts !== '' && (
          <span className={styles['originalAmount']}>{foreignAmounts}</span>
        )}
      </span>
    </li>
  );
}
