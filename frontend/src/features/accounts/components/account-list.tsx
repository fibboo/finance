import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';

import { EstimatedAmount } from '@/components/estimated-amount/estimated-amount';
import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import { listSkeletonKeys } from '@/components/skeleton/skeleton-keys';
import { useArrowKeySelection } from '@/hooks/use-arrow-key-selection';
import { MONEY_ACCOUNT_KINDS } from '@/lib/account-kinds';
import {
  CURRENCIES_LOAD_ERROR,
  type CurrencyMinorUnitsLoad,
  formatMoney,
  readMinorUnits,
} from '@/lib/format-money';

import { ACCOUNT_PAGE_SIZE, accountQueries } from '../api/account-queries';
import { readAccountLinkId, writeSelectedAccount } from '../api/selected-account';
import { useStripEdges } from '../hooks/use-strip-edges';
import { readEstimatedBaseBalance } from './account-estimate';
import { AccountMark } from './account-mark';
import styles from './account-list.module.css';
import { readAccountRateText } from './account-rate';

const ACCOUNT_SKELETON_COUNT = 3;
const STRIP_PAGE_SHARE = 0.8;

type AccountListProps = Readonly<{
  baseCurrency: string;
  currencyMinorUnitsLoad: CurrencyMinorUnitsLoad;
  chosenAccountId: string | undefined;
  defaultAccountId: string | undefined;
  header?: ReactNode;
}>;

export function AccountList({
  baseCurrency,
  currencyMinorUnitsLoad,
  chosenAccountId,
  defaultAccountId,
  header,
}: AccountListProps) {
  const { data: accountPage, isPending } = useQuery(
    accountQueries.list({
      size: ACCOUNT_PAGE_SIZE,
      kinds: [...MONEY_ACCOUNT_KINDS],
      order: 'recent_use',
    }),
  );
  const [searchParams] = useSearchParams();
  const arrowKeySelection = useArrowKeySelection({
    list: 'account-cards',
    orientation: 'horizontal',
    isFocusRequired: false,
  });
  const accountsRef = useRef<HTMLUListElement>(null);
  const { observeFirst, observeLast, isFirstInView, isLastInView } = useStripEdges();
  const isFailed = !isPending && accountPage === undefined;
  if (isFailed && header === undefined) {
    return null;
  }

  function scrollStrip(direction: number) {
    const strip = accountsRef.current;
    strip?.scrollBy({ left: direction * strip.clientWidth * STRIP_PAGE_SHARE, behavior: 'smooth' });
  }

  const currencyMinorUnits =
    currencyMinorUnitsLoad.status === 'success'
      ? currencyMinorUnitsLoad.currencyMinorUnits
      : undefined;
  const accounts = (accountPage?.items ?? []).flatMap((account) =>
    account.currency === null ? [] : [{ ...account, currency: account.currency }],
  );
  return (
    <section
      className={styles['accountList']}
      aria-label="Accounts"
      aria-busy={isPending || currencyMinorUnitsLoad.status === 'pending'}
    >
      <div className={styles['header']}>
        {header}
        <Link to="/accounts" className={styles['allLink']}>
          All
        </Link>
      </div>
      {!isFailed && currencyMinorUnitsLoad.status === 'error' && (
        <LoadError message={CURRENCIES_LOAD_ERROR} onRetry={currencyMinorUnitsLoad.retry} />
      )}
      {!isFailed && currencyMinorUnitsLoad.status !== 'error' && (
        <div className={styles['strip']}>
          {accounts.length > 1 && !isFirstInView && (
            <button
              type="button"
              className={styles['previous']}
              aria-label="Previous accounts"
              onClick={() => {
                scrollStrip(-1);
              }}
            >
              ‹
            </button>
          )}
          <ul ref={accountsRef} className={styles['accounts']}>
            {(accountPage === undefined || currencyMinorUnits === undefined) &&
              listSkeletonKeys(ACCOUNT_SKELETON_COUNT).map((key) => (
                <li
                  key={key}
                  className={`${styles['accountItem'] ?? ''} ${styles['account'] ?? ''}`}
                >
                  <Skeleton className={styles['markSkeleton']} />
                  <span className={styles['identity']}>
                    <Skeleton className={styles['nameSkeleton']} />
                  </span>
                  <Skeleton className={styles['detailSkeleton']} />
                  <span className={styles['amounts']}>
                    <Skeleton className={styles['balanceSkeleton']} />
                    <Skeleton className={styles['detailSkeleton']} />
                  </span>
                </li>
              ))}
            {currencyMinorUnits !== undefined &&
              accounts.map((account, index) => {
                const estimatedBaseBalance = readEstimatedBaseBalance(account);
                return (
                  <li
                    key={account.id}
                    ref={
                      index === 0
                        ? observeFirst
                        : index === accounts.length - 1
                          ? observeLast
                          : undefined
                    }
                    className={styles['accountItem']}
                  >
                    <Link
                      {...arrowKeySelection}
                      data-shown-by-default={
                        chosenAccountId === undefined && account.id === defaultAccountId
                          ? ''
                          : undefined
                      }
                      id={readAccountLinkId(account.id)}
                      to={{
                        search: writeSelectedAccount({
                          searchParams,
                          accountId: account.id,
                        }).toString(),
                      }}
                      preventScrollReset
                      aria-current={account.id === chosenAccountId ? 'true' : undefined}
                      className={`${styles['account'] ?? ''} ${account.id === chosenAccountId ? (styles['selected'] ?? '') : ''} ${chosenAccountId === undefined && account.id === defaultAccountId ? (styles['shownByDefault'] ?? '') : ''}`}
                    >
                      <AccountMark account={account} />
                      <span className={styles['identity']}>
                        <span className={styles['name']}>{account.name}</span>
                      </span>
                      <span className={styles['detail']}>
                        {account.currency}
                        <span className={styles['rate']}>
                          {readAccountRateText({ account, baseCurrency })}
                        </span>
                      </span>
                      <span
                        className={
                          Number(account.balance) < 0 ? styles['debtAmounts'] : styles['amounts']
                        }
                      >
                        <span className={styles['balance']}>
                          {estimatedBaseBalance === null ? (
                            formatMoney({
                              amount: Number(account.base_currency_balance),
                              currency: baseCurrency,
                              minorUnits: readMinorUnits({
                                currencyMinorUnits,
                                currency: baseCurrency,
                              }),
                            })
                          ) : (
                            <EstimatedAmount
                              amount={estimatedBaseBalance}
                              currency={baseCurrency}
                              minorUnits={readMinorUnits({
                                currencyMinorUnits,
                                currency: baseCurrency,
                              })}
                            />
                          )}
                        </span>
                        {account.currency !== baseCurrency && (
                          <span className={styles['accountBalance']}>
                            {formatMoney({
                              amount: Number(account.balance),
                              currency: account.currency,
                              minorUnits: readMinorUnits({
                                currencyMinorUnits,
                                currency: account.currency,
                              }),
                            })}
                          </span>
                        )}
                      </span>
                    </Link>
                  </li>
                );
              })}
          </ul>
          {accounts.length > 1 && !isLastInView && (
            <button
              type="button"
              className={styles['next']}
              aria-label="Next accounts"
              onClick={() => {
                scrollStrip(1);
              }}
            >
              ›
            </button>
          )}
        </div>
      )}
    </section>
  );
}
