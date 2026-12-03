import { Link, type To } from 'react-router';

import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import type { ArrowKeySelectionProps } from '@/hooks/use-arrow-key-selection';
import type { components } from '@/lib/api-schema';
import { type CurrencyMinorUnits, formatMoney, readMinorUnits } from '@/lib/format-money';

import { readEstimatedBaseBalance } from './account-estimate';
import { AccountMark } from './account-mark';
import { readAccountRateText } from './account-rate';
import styles from './account-row.module.css';

type Account = components['schemas']['Account'];

type AccountRowProps = Readonly<{
  account: Account & Readonly<{ currency: string }>;
  baseCurrency: string;
  currencyMinorUnits: CurrencyMinorUnits;
  typeLabel: string | undefined;
  linkId: string;
  to: To;
  isSelected: boolean;
  isShownByDefault: boolean;
  arrowKeySelection: ArrowKeySelectionProps | undefined;
}>;

function readAccountClassName({
  account,
  isSelected,
  isShownByDefault,
}: Readonly<{ account: Account; isSelected: boolean; isShownByDefault: boolean }>): string {
  const accountClassName = [
    styles['account'],
    Number(account.balance) < 0 ? styles['debtAccount'] : undefined,
    account.status === 'DELETED' ? styles['deleted'] : undefined,
    isSelected ? styles['selected'] : undefined,
    isShownByDefault ? styles['shownByDefault'] : undefined,
  ]
    .filter((className) => className !== undefined)
    .join(' ');
  return accountClassName;
}

export function AccountRow({
  account,
  baseCurrency,
  currencyMinorUnits,
  typeLabel,
  linkId,
  to,
  isSelected,
  isShownByDefault,
  arrowKeySelection,
}: AccountRowProps) {
  const hasDescription = account.description != null && account.description !== '';
  const isDeleted = account.status === 'DELETED';
  const rateText = readAccountRateText({ account, baseCurrency });
  const estimatedBaseBalance = readEstimatedBaseBalance(account);
  const baseMinorUnits = readMinorUnits({ currencyMinorUnits, currency: baseCurrency });
  return (
    <li className={readAccountClassName({ account, isSelected, isShownByDefault })}>
      <AccountMark account={account} />
      <span className={styles['identity']}>
        <Link
          {...arrowKeySelection}
          data-shown-by-default={isShownByDefault ? '' : undefined}
          id={linkId}
          to={to}
          preventScrollReset
          aria-current={isSelected ? 'true' : undefined}
          aria-label={
            hasDescription ? (isDeleted ? `${account.name} (deleted)` : account.name) : undefined
          }
          className={styles['name']}
        >
          {isDeleted ? (
            <s className={styles['nameLabel']}>{account.name}</s>
          ) : (
            <span className={styles['nameLabel']}>{account.name}</span>
          )}
          {hasDescription && <span className={styles['description']}> {account.description}</span>}
          {isDeleted && (
            <>
              {' '}
              <span className="visually-hidden">(deleted)</span>
            </>
          )}
        </Link>
        {(typeLabel !== undefined || account.currency !== baseCurrency) && (
          <span className={styles['currency']}>
            {typeLabel !== undefined && <span className={styles['typeLabel']}>{typeLabel}</span>}
            <span className={styles['currencySuffix']}>
              {typeLabel !== undefined && ' · '}
              {account.currency}
              {rateText !== undefined && ` · ${rateText}`}
            </span>
          </span>
        )}
      </span>
      <span className={styles['balance']}>
        {estimatedBaseBalance === null ? (
          formatMoney({
            amount: Number(account.base_currency_balance),
            currency: baseCurrency,
            minorUnits: baseMinorUnits,
          })
        ) : (
          <EstimatedAmount
            amount={estimatedBaseBalance}
            currency={baseCurrency}
            minorUnits={baseMinorUnits}
          />
        )}
      </span>
      {account.currency !== baseCurrency && (
        <span className={styles['accountBalance']}>
          {formatMoney({
            amount: Number(account.balance),
            currency: account.currency,
            minorUnits: readMinorUnits({ currencyMinorUnits, currency: account.currency }),
          })}
        </span>
      )}
    </li>
  );
}
