import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useEffect, useId } from 'react';
import { Link, useSearchParams } from 'react-router';

import { LoadError } from '@/components/load-error/load-error';
import { Skeleton } from '@/components/skeleton/skeleton';
import { listSkeletonKeys } from '@/components/skeleton/skeleton-keys';
import { useArrowKeySelection } from '@/hooks/use-arrow-key-selection';
import type { components } from '@/lib/api-schema';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import { revealHorizontally } from '@/lib/reveal-horizontally';

import { accountQueries } from '../api/account-queries';
import { classificationQueries } from '../api/classification-queries';
import { writeClassificationFilter } from '../api/category-type-filter';
import { writeSelectedAccount } from '../api/selected-account';
import { readAccountTypeLinkId, writeSelectedAccountType } from '../api/selected-account-type';
import { useDisplayedTypeIds } from '../hooks/use-displayed-type-ids';
import { useStripEdges } from '../hooks/use-strip-edges';
import { readAccountCountText } from './account-count';
import { readAccountTypeShare } from './account-type-share';
import styles from './account-type-list.module.css';

type AccountBalanceSummary = components['schemas']['AccountBalanceSummary'];

const TYPE_SKELETON_COUNT = 3;
const STRIP_PAGE_SHARE = 0.8;
const WHEEL_LINE_PIXELS = 16;
const SCROLL_EDGE_TOLERANCE = 1;
const LOAD_ERROR_MESSAGE = 'Account types could not be loaded.';
const ALL_TYPES_ID = 'all';
const ALL_TYPES_NOTE = 'Every type';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export type AccountTypeSelection =
  | Readonly<{ kind: 'home'; shownTypeId: string | undefined; isTypeChosen: boolean }>
  | Readonly<{
      kind: 'filter';
      chosenTypeId: string | undefined;
      isAllChosen: boolean;
      listSearchParams: URLSearchParams;
    }>;

type AccountTypeListProps = Readonly<{
  baseCurrency: string;
  selection: AccountTypeSelection;
  renderBalance: ((balance: Readonly<AccountBalanceSummary>) => ReactNode) | undefined;
}>;

function readTypeClassName({
  isShown,
  isTypeChosen,
}: Readonly<{ isShown: boolean; isTypeChosen: boolean }>): string {
  const typeClassName = [
    styles['type'],
    isShown && isTypeChosen ? styles['selected'] : undefined,
    isShown && !isTypeChosen ? styles['shownByDefault'] : undefined,
  ]
    .filter((className) => className !== undefined)
    .join(' ');
  return typeClassName;
}

function readTypeSearch({
  selection,
  searchParams,
  typeId,
}: Readonly<{
  selection: AccountTypeSelection;
  searchParams: URLSearchParams;
  typeId: string | undefined;
}>): string {
  const typeSearchParams =
    selection.kind === 'home'
      ? writeSelectedAccountType({ searchParams, accountTypeId: typeId })
      : writeClassificationFilter({
          searchParams: writeSelectedAccount({
            searchParams: selection.listSearchParams,
            accountId: undefined,
          }),
          param: 'account_type',
          classificationIds: typeId === undefined ? [] : [typeId],
        });
  return typeSearchParams.toString();
}

function readShownTypeId(selection: AccountTypeSelection): string | undefined {
  const shownTypeId =
    selection.kind === 'home'
      ? selection.shownTypeId
      : selection.isAllChosen
        ? ALL_TYPES_ID
        : selection.chosenTypeId;
  return shownTypeId;
}

function readWheelPixels({
  event,
  strip,
}: Readonly<{ event: WheelEvent; strip: HTMLElement }>): number {
  const scale =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? WHEEL_LINE_PIXELS
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? strip.clientWidth
        : 1;
  const wheelPixels = event.deltaY * scale;
  return wheelPixels;
}

function scrollByWheel(element: HTMLElement | null): (() => void) | undefined {
  if (element === null) {
    return undefined;
  }

  const strip: HTMLElement = element;

  function handleWheel(event: WheelEvent) {
    const isVertical = Math.abs(event.deltaY) > Math.abs(event.deltaX);
    const maxScrollLeft = strip.scrollWidth - strip.clientWidth;
    const isAtEdge =
      event.deltaY < 0
        ? strip.scrollLeft <= SCROLL_EDGE_TOLERANCE
        : strip.scrollLeft >= maxScrollLeft - SCROLL_EDGE_TOLERANCE;
    if (
      event.shiftKey ||
      event.ctrlKey ||
      !isVertical ||
      maxScrollLeft <= SCROLL_EDGE_TOLERANCE ||
      isAtEdge
    ) {
      return;
    }

    event.preventDefault();
    strip.scrollBy({ left: readWheelPixels({ event, strip }), behavior: 'instant' });
  }

  strip.addEventListener('wheel', handleWheel, { passive: false });
  return () => {
    strip.removeEventListener('wheel', handleWheel);
  };
}

export function AccountTypeList({ baseCurrency, selection, renderBalance }: AccountTypeListProps) {
  const shownTypeId = readShownTypeId(selection);
  const isTypeChosen = selection.kind === 'filter' || selection.isTypeChosen;
  const summaryQuery = useQuery(accountQueries.summary({}));
  const classificationsQuery = useQuery(classificationQueries.list('MONEY_ACCOUNT'));
  const classifications = classificationsQuery.data;
  const [searchParams] = useSearchParams();
  const stripId = useId();
  const arrowKeySelection = useArrowKeySelection({
    list: 'account-types',
    orientation: 'horizontal',
    isFocusRequired: selection.kind === 'filter',
  });
  const { observeFirst, observeLast, isFirstInView, isLastInView } = useStripEdges();
  const displayedTypeIds = useDisplayedTypeIds(
    summaryQuery.data?.types.map((type) => type.classification_id) ?? [],
  );
  const types = displayedTypeIds.flatMap((typeId) => {
    const typeBalance = summaryQuery.data?.types.find((type) => type.classification_id === typeId);
    const name = classifications?.find((classification) => classification.id === typeId)?.name;
    return typeBalance === undefined || name === undefined ? [] : [{ ...typeBalance, name }];
  });
  const isDesktop = useIsDesktop();
  const isLoaded =
    summaryQuery.data !== undefined && classifications !== undefined && renderBalance !== undefined;
  useEffect(() => {
    if (isLoaded && isDesktop && shownTypeId !== undefined) {
      revealHorizontally(document.getElementById(readAccountTypeLinkId(shownTypeId)));
    }
  }, [isLoaded, isDesktop, shownTypeId]);
  const isFailed =
    (summaryQuery.isError && summaryQuery.data === undefined) ||
    (classificationsQuery.isError && classifications === undefined);
  const isStripScrollable = types.length + (selection.kind === 'filter' ? 1 : 0) > 1;
  if (isLoaded && types.length === 0) {
    return null;
  }

  if (isFailed) {
    return (
      <section className={styles['typesPanel']} aria-label="Accounts by type">
        <LoadError
          message={LOAD_ERROR_MESSAGE}
          onRetry={() => {
            void summaryQuery.refetch();
            void classificationsQuery.refetch();
          }}
        />
      </section>
    );
  }

  function scrollStrip(direction: number) {
    const strip = document.getElementById(stripId);
    const isMotionReduced = window.matchMedia(REDUCED_MOTION_QUERY).matches;
    strip?.scrollBy({
      left: direction * strip.clientWidth * STRIP_PAGE_SHARE,
      behavior: isMotionReduced ? 'instant' : 'smooth',
    });
  }

  return (
    <section
      className={styles['typesPanel']}
      aria-labelledby={`${stripId}-title`}
      aria-busy={!isLoaded}
    >
      <div className={selection.kind === 'home' ? styles['header'] : 'visually-hidden'}>
        <h2 id={`${stripId}-title`} className={styles['title']}>
          Accounts by type
        </h2>
        {selection.kind === 'home' && (
          <>
            <small className={styles['baseCurrency']}>Balances in {baseCurrency}</small>
            <Link to="/accounts" className={styles['allLink']}>
              All
            </Link>
          </>
        )}
      </div>
      <div className={styles['strip']}>
        {isStripScrollable && !isFirstInView && (
          <button
            type="button"
            className={styles['previous']}
            aria-label="Previous types"
            onClick={() => {
              scrollStrip(-1);
            }}
          >
            ‹
          </button>
        )}
        <ul id={stripId} ref={scrollByWheel} className={styles['types']}>
          {!isLoaded &&
            listSkeletonKeys(TYPE_SKELETON_COUNT).map((key) => (
              <li key={key} className={styles['typeItem']}>
                <span className={styles['type']}>
                  <Skeleton className={styles['nameSkeleton']} />
                  <Skeleton className={styles['amountSkeleton']} />
                  <Skeleton className={styles['countSkeleton']} />
                </span>
              </li>
            ))}
          {isLoaded && selection.kind === 'filter' && (
            <li ref={observeFirst} className={styles['typeItem']}>
              <Link
                {...arrowKeySelection}
                id={readAccountTypeLinkId(ALL_TYPES_ID)}
                to={{ search: readTypeSearch({ selection, searchParams, typeId: undefined }) }}
                replace
                preventScrollReset
                aria-current={selection.isAllChosen ? 'true' : undefined}
                className={readTypeClassName({
                  isShown: selection.isAllChosen,
                  isTypeChosen: true,
                })}
              >
                <span className={styles['name']}>All</span>
                <span className={styles['count']}>
                  <span aria-hidden="true">{summaryQuery.data.total.account_count}</span>
                  <span className="visually-hidden">
                    {readAccountCountText(summaryQuery.data.total.account_count)}
                  </span>
                </span>
                <span className={styles['amount']}>{renderBalance(summaryQuery.data.total)}</span>
                <span className={styles['allNote']}>{ALL_TYPES_NOTE}</span>
              </Link>
            </li>
          )}
          {isLoaded &&
            types.map((type, index) => {
              const isShown = type.classification_id === shownTypeId;
              const share = readAccountTypeShare({ typeBalance: type, typeBalances: types });
              return (
                <li
                  key={type.classification_id}
                  ref={
                    index === 0 && selection.kind === 'home'
                      ? observeFirst
                      : index === types.length - 1
                        ? observeLast
                        : undefined
                  }
                  className={styles['typeItem']}
                >
                  <Link
                    {...arrowKeySelection}
                    data-shown-by-default={!isTypeChosen && isShown ? '' : undefined}
                    id={readAccountTypeLinkId(type.classification_id)}
                    to={{
                      search: readTypeSearch({
                        selection,
                        searchParams,
                        typeId: type.classification_id,
                      }),
                    }}
                    replace={selection.kind === 'filter'}
                    preventScrollReset
                    aria-current={isTypeChosen && isShown ? 'true' : undefined}
                    className={readTypeClassName({ isShown, isTypeChosen })}
                  >
                    <span className={styles['name']}>{type.name}</span>
                    <span className={styles['count']}>
                      <span aria-hidden="true">{type.account_count}</span>
                      <span className="visually-hidden">
                        {readAccountCountText(type.account_count)}
                      </span>
                    </span>
                    <span className={styles['amount']}>{renderBalance(type)}</span>
                    {share !== undefined && (
                      <span className={styles['share']}>
                        <span className={styles['shareTrack']} aria-hidden="true">
                          <span
                            className={share.isOwed ? styles['owedBar'] : styles['shareBar']}
                            style={{ width: `${String(Math.min(share.percent, 100))}%` }}
                          />
                        </span>
                        <span className={styles['shareText']}>{share.text}</span>
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
        </ul>
        {isStripScrollable && !isLastInView && (
          <button
            type="button"
            className={styles['next']}
            aria-label="Next types"
            onClick={() => {
              scrollStrip(1);
            }}
          >
            ›
          </button>
        )}
      </div>
    </section>
  );
}
