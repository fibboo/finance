import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import {
  CATALOG_DESCRIPTION_SEPARATOR,
  CATALOG_MENU_COLLAPSE_RANGE,
  CatalogTransactions,
} from '@/app/catalog-transactions';
import { readLocationTransactionsLink } from '@/app/transactions-link';
import { CatalogFilters } from '@/components/catalog-list/catalog-filters';
import { CatalogList } from '@/components/catalog-list/catalog-list';
import { CatalogRowActions } from '@/components/catalog-list/catalog-row-actions';
import {
  readCatalogDeleteButtonId,
  readNeighbourCatalogRowLinkId,
} from '@/components/catalog-list/catalog-row-focus';
import { readCatalogSearch, writeCatalogSearch } from '@/components/catalog-list/catalog-search';
import {
  readIsDeletedShown,
  readListedStatuses,
  storeIsDeletedShown,
  useStoredIsDeletedShown,
  writeIsDeletedShown,
} from '@/components/catalog-list/deleted-filter';
import { NoEntries } from '@/components/catalog-list/no-entries';
import { NoMatchingEntries } from '@/components/catalog-list/no-matching-entries';
import { DeleteConfirmation } from '@/components/delete-confirmation/delete-confirmation';
import { LOCATION_ICON_PATH } from '@/components/location-icon';
import { NewButton } from '@/components/new-button/new-button';
import { Page } from '@/components/page/page';
import { SearchField } from '@/components/search-field/search-field';
import { Sheet } from '@/components/sheet/sheet';
import { dictionaryQueries } from '@/features/dictionaries/api/dictionary-queries';
import { locationMutations } from '@/features/locations/api/location-mutations';
import { LOCATION_PAGE_SIZE, locationQueries } from '@/features/locations/api/location-queries';
import {
  readLocationLinkId,
  readSelectedLocationId,
  writeSelectedLocation,
} from '@/features/locations/api/selected-location';
import {
  LOCATION_DELETE_TITLE,
  readLocationDeleteText,
} from '@/features/locations/components/location-delete-copy';
import { LocationForm } from '@/features/locations/components/location-form';
import { LocationRestoreForm } from '@/features/locations/components/location-restore-form';
import { writeSelectedTransaction } from '@/features/transactions/api/selected-transaction';
import { transactionQueries } from '@/features/transactions/api/transaction-queries';
import { useIsDesktop } from '@/hooks/use-is-desktop';
import { useListedEntry } from '@/hooks/use-listed-entry';
import { TYPED_SEARCH_STATE, useSearchField } from '@/hooks/use-search-field';
import { ApiError } from '@/lib/api-error';
import { isThrownWithoutData } from '@/lib/query-meta';
import { readSearchTerm } from '@/lib/search-term';

import styles from './locations.module.css';

export const handle = { fullMenuCollapseRanges: [CATALOG_MENU_COLLAPSE_RANGE] };

const LOCATION_SEARCH_FIELD_ID = 'location-search';
const LOCATION_GROUP_KEY = 'LOCATIONS';

function readLocationCount(
  total: number | undefined,
): Readonly<{ value: number; label: string }> | undefined {
  const locationCount =
    total === undefined
      ? undefined
      : { value: total, label: total === 1 ? 'location' : 'locations' };
  return locationCount;
}

export function Component() {
  const isDesktop = useIsDesktop();
  const [isCreating, setIsCreating] = useState(false);
  const [focusedLocationId, setFocusedLocationId] = useState<string | undefined>(undefined);
  const [renamedNeighbourLinkId, setRenamedNeighbourLinkId] = useState<string | undefined>(
    undefined,
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const listSearchParams = writeSelectedTransaction({ searchParams, transactionId: undefined });
  const search = readCatalogSearch(searchParams);
  const searchField = useSearchField(search);
  const searchTerm = readSearchTerm(search);
  const isStoredDeletedShown = useStoredIsDeletedShown('locations');
  const isDeletedShown = readIsDeletedShown({ searchParams, isStoredDeletedShown });
  const { data: dictionaries } = useQuery({
    ...dictionaryQueries.accounting(),
    throwOnError: true,
  });
  const { data: activeLocationPage } = useQuery({
    ...locationQueries.list({ size: LOCATION_PAGE_SIZE, order: 'recent_use' }),
    throwOnError: isThrownWithoutData,
  });
  const { data: locationPage } = useQuery({
    ...locationQueries.list({
      size: LOCATION_PAGE_SIZE,
      order: 'recent_use',
      statuses: readListedStatuses(isDeletedShown),
      ...(searchTerm !== undefined && { search_term: searchTerm }),
    }),
    throwOnError: isThrownWithoutData,
  });
  const isNothingMatched = searchTerm !== undefined && locationPage?.items.length === 0;
  const hasNoEntries = searchTerm === undefined && locationPage?.items.length === 0;
  const groups =
    locationPage === undefined || isNothingMatched
      ? undefined
      : [{ key: LOCATION_GROUP_KEY, heading: undefined, entries: locationPage.items }];
  const selectedLocationId = readSelectedLocationId(searchParams);
  const chosenLocation = locationPage?.items.find((location) => location.id === selectedLocationId);
  const shownLocation = chosenLocation ?? (isNothingMatched ? undefined : locationPage?.items[0]);
  const [editedLocation, setEditedLocationId] = useListedEntry(locationPage?.items);
  const [confirmedLocation, setConfirmedLocationId] = useListedEntry(locationPage?.items);
  const [renamedLocation, setRenamedLocationId] = useListedEntry(
    locationPage?.items.filter((location) => location.status === 'DELETED'),
  );
  const relatedQueryKeys = [
    transactionQueries.feeds().queryKey,
    transactionQueries.details().queryKey,
  ];
  const locationDelete = useMutation(locationMutations.delete(relatedQueryKeys));
  const locationRestore = useMutation(locationMutations.restore(relatedQueryKeys));

  function closeForm() {
    setIsCreating(false);
  }

  function closeEditForm() {
    setEditedLocationId(undefined);
  }

  function closeRestoreForm() {
    setRenamedLocationId(undefined);
  }

  function closeConfirmation(locationId: string) {
    setConfirmedLocationId(undefined);
    document.getElementById(readCatalogDeleteButtonId(locationId))?.focus();
  }

  return (
    <Page
      title="Locations"
      count={readLocationCount(activeLocationPage?.total)}
      actions={
        <>
          <SearchField
            key={searchField.fieldKey}
            id={LOCATION_SEARCH_FIELD_ID}
            label="Search locations"
            term={search}
            isFocusedOnMount={searchField.isFocusedOnMount}
            onSearch={(nextSearch) => {
              setSearchParams(
                writeCatalogSearch({ searchParams: listSearchParams, search: nextSearch }),
                {
                  replace: true,
                  state: TYPED_SEARCH_STATE,
                },
              );
            }}
          />
          <NewButton
            entityName="location"
            isDisabled={false}
            onClick={() => {
              setIsCreating(true);
            }}
          />
        </>
      }
    >
      <div className={styles['locations']}>
        <div className={styles['list']}>
          <CatalogFilters
            segment={undefined}
            isDeletedShown={isDeletedShown}
            onDeletedShownChange={(nextIsDeletedShown) => {
              setSearchParams(
                writeIsDeletedShown({
                  searchParams: listSearchParams,
                  isStoredDeletedShown,
                  isDeletedShown: nextIsDeletedShown,
                }),
                { replace: true },
              );
              storeIsDeletedShown({ page: 'locations', isDeletedShown: nextIsDeletedShown });
            }}
          />
          {isNothingMatched ? (
            <NoMatchingEntries
              entityNames="locations"
              onClear={() => {
                searchField.focusAfterClear();
                setSearchParams(
                  writeCatalogSearch({ searchParams: listSearchParams, search: '' }),
                  {
                    replace: true,
                  },
                );
              }}
            />
          ) : hasNoEntries ? (
            <NoEntries
              iconPath={LOCATION_ICON_PATH}
              title={isDeletedShown ? 'No deleted locations' : 'No locations yet'}
              text={
                isDeletedShown
                  ? 'Locations you delete show up here.'
                  : 'Add the places you pay at, like a shop or a café.'
              }
            />
          ) : (
            <CatalogList
              label="Locations"
              groups={groups}
              selection={
                isDesktop
                  ? {
                      chosenEntryId: chosenLocation?.id,
                      defaultEntryId: shownLocation?.id,
                      readEntryLink: (locationId) => ({
                        search: writeSelectedLocation({
                          searchParams: listSearchParams,
                          locationId,
                        }).toString(),
                      }),
                      readEntryLinkId: readLocationLinkId,
                    }
                  : undefined
              }
              readTransactionsLink={(location) => readLocationTransactionsLink(location.id)}
              renderMark={() => (
                <svg className={styles['markIcon']} viewBox="0 0 24 24">
                  <path d={LOCATION_ICON_PATH} />
                </svg>
              )}
              renderActions={(location) => (
                <CatalogRowActions
                  entry={location}
                  transactionsLink={
                    isDesktop ? undefined : readLocationTransactionsLink(location.id)
                  }
                  isRestorePending={locationRestore.isPending}
                  isFocusRequested={location.id === focusedLocationId}
                  onFocused={() => {
                    setFocusedLocationId(undefined);
                  }}
                  onEdit={() => {
                    setEditedLocationId(location.id);
                  }}
                  onDelete={() => {
                    setConfirmedLocationId(location.id);
                  }}
                  onRestore={() => {
                    const neighbourLinkId = readNeighbourCatalogRowLinkId(location.id);
                    locationRestore.mutate(
                      { location_id: location.id },
                      {
                        onSuccess: () => {
                          document
                            .getElementById(neighbourLinkId ?? LOCATION_SEARCH_FIELD_ID)
                            ?.focus();
                        },
                        onError: (error) => {
                          if (
                            error instanceof ApiError &&
                            error.error_code === 'NAME_ALREADY_EXISTS'
                          ) {
                            setRenamedLocationId(location.id);
                            setRenamedNeighbourLinkId(neighbourLinkId);
                          }
                        },
                      },
                    );
                  }}
                />
              )}
            />
          )}
        </div>
        {isDesktop && (shownLocation !== undefined || locationPage === undefined) && (
          <CatalogTransactions
            entryFeed={
              shownLocation === undefined
                ? undefined
                : {
                    name: shownLocation.name,
                    isDeleted: shownLocation.status === 'DELETED',
                    description: ['Location', 'recent transactions'].join(
                      CATALOG_DESCRIPTION_SEPARATOR,
                    ),
                    filterQuery: { location_ids: [shownLocation.id] },
                    transactionsLink: readLocationTransactionsLink(shownLocation.id),
                  }
            }
            emptyText="No transactions at this location yet"
            transactionTypes={dictionaries?.transaction_types}
          />
        )}
      </div>
      {isCreating && (
        <Sheet label="New location" onClose={closeForm}>
          <LocationForm
            mode={{ kind: 'create', name: '', onCreated: closeForm }}
            onBack={closeForm}
          />
        </Sheet>
      )}
      {editedLocation !== undefined && (
        <Sheet label="Edit location" onClose={closeEditForm}>
          <LocationForm
            mode={{
              kind: 'edit',
              location: editedLocation,
              relatedQueryKeys,
              onSaved: () => {
                setEditedLocationId((openLocationId) =>
                  openLocationId === editedLocation.id ? undefined : openLocationId,
                );
              },
            }}
            onBack={closeEditForm}
          />
        </Sheet>
      )}
      {renamedLocation !== undefined && (
        <Sheet label="Restore location" onClose={closeRestoreForm}>
          <LocationRestoreForm
            location={renamedLocation}
            relatedQueryKeys={relatedQueryKeys}
            onRestored={() => {
              closeRestoreForm();
              document.getElementById(renamedNeighbourLinkId ?? LOCATION_SEARCH_FIELD_ID)?.focus();
            }}
            onBack={closeRestoreForm}
          />
        </Sheet>
      )}
      {confirmedLocation !== undefined && (
        <DeleteConfirmation
          title={LOCATION_DELETE_TITLE}
          text={readLocationDeleteText(confirmedLocation.name)}
          isPending={locationDelete.isPending}
          onCancel={() => {
            closeConfirmation(confirmedLocation.id);
          }}
          onConfirm={() => {
            const neighbourLinkId = readNeighbourCatalogRowLinkId(confirmedLocation.id);
            locationDelete.mutate(confirmedLocation.id, {
              onSuccess: () => {
                setConfirmedLocationId(undefined);
                document.getElementById(neighbourLinkId ?? LOCATION_SEARCH_FIELD_ID)?.focus();
              },
              onError: () => {
                closeConfirmation(confirmedLocation.id);
                setFocusedLocationId(confirmedLocation.id);
              },
            });
          }}
        />
      )}
    </Page>
  );
}
