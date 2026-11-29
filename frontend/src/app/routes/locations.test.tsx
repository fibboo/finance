import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, expect, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { Component } from './locations';

const spar = {
  name: 'Spar',
  description: 'Near home',
  id: '4a52f0e1-1d7b-4a52-9f3a-0b5c1f0e8d44',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  status: 'ACTIVE',
  created_at: '2026-10-01T09:00:00Z',
  updated_at: '2026-10-01T09:00:00Z',
} satisfies components['schemas']['Location'];

const coffeeLab = {
  ...spar,
  name: 'Coffee Lab',
  description: null,
  id: '1d7b4a52-f0e1-4a52-9f3a-0b5c1f0e8d45',
} satisfies components['schemas']['Location'];

const oldMarket = {
  ...spar,
  name: 'Old market',
  description: 'Closed in spring',
  id: '1d7b4a52-f0e1-4a52-9f3a-0b5c1f0e8d46',
  status: 'DELETED',
} satisfies components['schemas']['Location'];

const wallet = {
  name: 'Wallet',
  description: null,
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a03',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '412.50',
  currency: 'USD',
  color: null,
  base_currency_rate: '1',
  status: 'ACTIVE',
  base_currency_balance: '412.50',
} satisfies components['schemas']['Account'];

const groceries = {
  ...wallet,
  name: 'Groceries',
  id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  kind: 'EXPENSE',
  balance: '0',
  currency: null,
  base_currency_balance: '0',
} satisfies components['schemas']['Account'];

const sparPurchase = {
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c60',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  transaction_date: '2026-10-20',
  comment: null,
  base_currency_amount: '42.80',
  location: spar,
  income_period: null,
  transaction_type: 'EXPENSE',
  status: 'ACTIVE',
  created_at: '2026-10-20T09:00:00Z',
  updated_at: '2026-10-20T09:00:00Z',
  postings: [
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a80',
      amount: '-42.80',
      currency: 'USD',
      base_amount: '-42.80',
      account: wallet,
    },
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a81',
      amount: '42.80',
      currency: 'USD',
      base_amount: '42.80',
      account: groceries,
    },
  ],
} satisfies components['schemas']['Transaction'];

function readLocationPage(
  items: readonly components['schemas']['Location'][],
): components['schemas']['Page_Location_'] {
  const locationPage = { items: [...items], total: items.length, page: 1, size: 100, pages: 1 };
  return locationPage;
}

beforeEach(() => {
  // 768 px of jsdom's window over 52 px rows give pages of 15
  document.documentElement.style.fontSize = '16px';
  document.documentElement.style.setProperty('--size-transaction-row', '3.25rem');
  server.use(
    http.get('http://localhost/api/user/me', () =>
      HttpResponse.json({
        id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
        username: 'nikita',
        avatar: null,
        registration_provider: 'GOOGLE',
        base_currency: 'USD',
        external_users: [],
      } satisfies components['schemas']['User']),
    ),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json({
        currencies: [
          { key: 'EUR', label: 'Euro', minor_units: 2 },
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
        transaction_types: [{ key: 'EXPENSE', label: 'Expense' }],
        transaction_orders: [],
      } satisfies components['schemas']['AccountingDictionaries']),
    ),
  );
});

test('shows the number of active locations and lists only the active ones by recent use', async () => {
  // arrange
  const requestedQueries: URLSearchParams[] = [];
  server.use(
    http.get('http://localhost/api/accounting/locations', ({ request }) => {
      const query = new URL(request.url).searchParams;
      requestedQueries.push(query);
      const items = query.getAll('statuses').includes('DELETED') ? [oldMarket] : [spar, coffeeLab];
      return HttpResponse.json(readLocationPage(items));
    }),
  );

  // act
  render(<Component />, { initialEntries: ['/locations'] });

  // assert
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Locations, 2 locations' }),
  ).toBeInTheDocument();
  const list = await screen.findByRole('region', { name: 'Locations' });
  await within(list).findByText('Spar');
  expect(within(list).getAllByRole('listitem')).toHaveLength(2);
  expect(within(list).getByText('Near home')).toBeInTheDocument();
  expect(within(list).queryByText('Old market')).not.toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Deleted' })).not.toBeChecked();
  expect(new Set(requestedQueries.map((query) => query.get('order')))).toEqual(
    new Set(['recent_use']),
  );
  expect(requestedQueries.some((query) => query.getAll('statuses').includes('DELETED'))).toBe(
    false,
  );
});

test('shows the transactions column and the card before the locations answer on desktop', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 1440);
  server.use(
    http.get('http://localhost/api/accounting/locations', async () => {
      await delay('infinite');
    }),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByRole('region', { name: 'Transactions' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
});

test('lists only the deleted locations with Deleted on and keeps it in the URL', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedStatuses: string[] = [];
  server.use(
    http.get('http://localhost/api/accounting/locations', ({ request }) => {
      const statuses = new URL(request.url).searchParams.getAll('statuses');
      requestedStatuses.push(statuses.join());
      const items = statuses.includes('DELETED') ? [oldMarket] : [spar];
      return HttpResponse.json(readLocationPage(items));
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  expect(await within(list).findByText('Spar')).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('switch', { name: 'Deleted' }));

  // assert
  await waitFor(() => {
    expect(within(list).queryByText('Spar')).not.toBeInTheDocument();
  });
  expect(within(list).getByText('(deleted)', { exact: false }).closest('s')).toHaveTextContent(
    'Old market',
  );
  expect(requestedStatuses).toContain('DELETED');
  expect(new URLSearchParams(router.state.location.search).get('deleted')).toBe('on');
});

test('opens with Deleted on when it was turned on on an earlier visit and stores turning it off', async () => {
  // arrange
  const user = userEvent.setup();
  localStorage.setItem('deleted-only:locations', 'on');
  server.use(
    http.get('http://localhost/api/accounting/locations', ({ request }) => {
      const statuses = new URL(request.url).searchParams.getAll('statuses');
      const items = statuses.includes('DELETED') ? [oldMarket] : [spar];
      return HttpResponse.json(readLocationPage(items));
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  expect(await within(list).findByText('Old market')).toBeInTheDocument();
  expect(within(list).queryByText('Spar')).not.toBeInTheDocument();
  expect(screen.getByRole('switch', { name: 'Deleted' })).toBeChecked();

  // act
  await user.click(screen.getByRole('switch', { name: 'Deleted' }));

  // assert
  expect(await within(list).findByText('Spar')).toBeInTheDocument();
  expect(localStorage.getItem('deleted-only:locations')).toBe('off');
  expect(new URLSearchParams(router.state.location.search).get('deleted')).toBe('off');
});

test('requests the search term and offers to clear a search that matches nothing', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedTerms: string[] = [];
  server.use(
    http.get('http://localhost/api/accounting/locations', ({ request }) => {
      const searchTerm = new URL(request.url).searchParams.get('search_term');
      requestedTerms.push(searchTerm ?? '');
      return HttpResponse.json(readLocationPage(searchTerm === null ? [spar] : []));
    }),
  );
  render(<Component />, { initialEntries: ['/locations?search=zoo'] });
  expect(await screen.findByText('No locations match this search')).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Clear search' }));

  // assert
  const list = await screen.findByRole('region', { name: 'Locations' });
  expect(await within(list).findByText('Spar')).toBeInTheDocument();
  expect(requestedTerms).toContain('zoo');
});

test('opens filtered transactions from an active entry and offers Restore on a deleted row on a phone', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 390);
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, oldMarket])),
    ),
  );

  // act
  const { router } = render(<Component />, { initialEntries: ['/locations'] });

  // assert
  const list = await screen.findByRole('region', { name: 'Locations' });
  await within(list).findByText('Spar');
  const [sparRow, oldMarketRow] = within(list).getAllByRole('listitem');
  if (sparRow === undefined || oldMarketRow === undefined) {
    throw new Error('Both locations have a row.');
  }

  expect(within(sparRow).getByRole('link', { name: 'Transactions' })).toHaveAttribute(
    'href',
    `/transactions?location_ids=${spar.id}`,
  );
  expect(within(sparRow).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  expect(within(sparRow).getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  expect(within(oldMarketRow).getAllByRole('button')).toHaveLength(1);
  expect(within(oldMarketRow).getByRole('button', { name: 'Restore' })).toBeInTheDocument();
  const entryLink = within(sparRow).getByRole('link', { name: spar.name });
  expect(entryLink).toHaveAttribute(
    'href',
    within(sparRow).getByRole('link', { name: 'Transactions' }).getAttribute('href'),
  );
  expect(within(oldMarketRow).queryByRole('link')).not.toBeInTheDocument();

  // act
  await user.click(entryLink);

  // assert
  expect(router.state.location.pathname).toBe('/transactions');
  expect(new URLSearchParams(router.state.location.search).get('location_ids')).toBe(spar.id);
});

test('gives an active row Edit and Delete without Transactions on desktop', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, oldMarket])),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/locations'] });

  // assert
  const list = await screen.findByRole('region', { name: 'Locations' });
  await within(list).findByText('Spar');
  const [sparRow, oldMarketRow] = within(list).getAllByRole('listitem');
  if (sparRow === undefined || oldMarketRow === undefined) {
    throw new Error('Both entries have a row.');
  }

  expect(within(sparRow).queryByRole('link', { name: 'Transactions' })).not.toBeInTheDocument();
  expect(
    within(sparRow)
      .getAllByRole('button')
      .map((button) => button.title),
  ).toEqual(['Edit', 'Delete']);
  expect(
    within(oldMarketRow)
      .getAllByRole('button')
      .map((button) => button.title),
  ).toEqual(['Restore']);
});

test('creates a location from New location and lists it', async () => {
  // arrange
  const user = userEvent.setup();
  let locations: components['schemas']['Location'][] = [spar];
  let createdBody: unknown;
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage(locations)),
    ),
    http.post('http://localhost/api/accounting/locations', async ({ request }) => {
      createdBody = await request.json();
      locations = [spar, coffeeLab];
      return HttpResponse.json(coffeeLab, { status: 201 });
    }),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  await within(list).findByText('Spar');
  await user.click(screen.getByRole('button', { name: 'New location' }));
  const form = await screen.findByRole('form', { name: 'New location' });
  await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Coffee Lab');
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Create location' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Create location' }));

  // assert
  expect(await within(list).findByText('Coffee Lab')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'New location' })).not.toBeInTheDocument();
  expect(createdBody).toEqual({ name: 'Coffee Lab', description: null });
});

test('edits a location from its row and lists the saved name', async () => {
  // arrange
  const user = userEvent.setup();
  let locations: components['schemas']['Location'][] = [spar];
  let updatedBody: unknown;
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage(locations)),
    ),
    http.put(`http://localhost/api/accounting/locations/${spar.id}`, async ({ request }) => {
      updatedBody = await request.json();
      const saved = { ...spar, name: 'Spar Express' } satisfies components['schemas']['Location'];
      locations = [saved];
      return HttpResponse.json(saved);
    }),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  await user.click(await within(list).findByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit location' });
  const name = within(form).getByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, 'Spar Express');
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await within(list).findByText('Spar Express')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit location' })).not.toBeInTheDocument();
  expect(updatedBody).toEqual({ name: 'Spar Express', description: 'Near home' });
});

test('shows a taken name at the Name field of Edit location', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar])),
    ),
    http.put(`http://localhost/api/accounting/locations/${spar.id}`, () =>
      HttpResponse.json(
        {
          error_code: 'NAME_ALREADY_EXISTS',
          message: 'This name is already taken',
        } satisfies components['schemas']['ErrorResponse'],
        { status: 409 },
      ),
    ),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  await user.click(await within(list).findByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit location' });
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Save changes' }));

  // assert
  await waitFor(() => {
    expect(within(form).getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(
      'This name is already taken',
    );
  });
});

test('deletes a location after the confirmation', async () => {
  // arrange
  const user = userEvent.setup();
  let locations: components['schemas']['Location'][] = [spar, coffeeLab];
  let deletedId: unknown;
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage(locations)),
    ),
    http.delete('http://localhost/api/accounting/locations/:locationId', ({ params }) => {
      deletedId = params['locationId'];
      locations = [coffeeLab];
      return HttpResponse.json({ ...spar, status: 'DELETED' });
    }),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });
  await within(list).findByText('Spar');
  const [sparRow] = within(list).getAllByRole('listitem');
  if (sparRow === undefined) {
    throw new Error('Spar has a row.');
  }

  await user.click(within(sparRow).getByRole('button', { name: 'Delete' }));
  const confirmation = await screen.findByRole('alertdialog', { name: 'Delete this location?' });

  // act
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

  // assert
  await waitFor(() => {
    expect(within(list).queryByText('Spar')).not.toBeInTheDocument();
  });
  expect(deletedId).toBe(spar.id);
});

test('restores the last deleted location, shows that nothing is deleted and moves the focus to the search field', async () => {
  // arrange
  const user = userEvent.setup();
  let deletedLocations: components['schemas']['Location'][] = [oldMarket];
  let restoreCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage(deletedLocations)),
    ),
    http.post(`http://localhost/api/accounting/locations/${oldMarket.id}/restore`, () => {
      restoreCount += 1;
      deletedLocations = [];
      return HttpResponse.json({
        ...oldMarket,
        status: 'ACTIVE',
      } satisfies components['schemas']['Location']);
    }),
  );
  render(<Component />, { initialEntries: ['/locations?deleted=on'] });
  const list = await screen.findByRole('region', { name: 'Locations' });

  // act
  await user.click(await within(list).findByRole('button', { name: 'Restore' }));

  // assert
  expect(await screen.findByText('No deleted locations')).toBeInTheDocument();
  expect(screen.getByText('Locations you delete show up here.')).toBeInTheDocument();
  expect(screen.getByRole('searchbox', { name: 'Search locations' })).toHaveFocus();
  expect(restoreCount).toBe(1);
});

test('opens Restore location when a restore is refused because the name is taken', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/locations', ({ request }) =>
      HttpResponse.json(
        readLocationPage(
          new URL(request.url).searchParams.has('search_term')
            ? [{ ...oldMarket, id: '9e0f1a2b-4e6a-4c7d-8e9f-5a1d9c3e3c50', status: 'ACTIVE' }]
            : [oldMarket],
        ),
      ),
    ),
    http.post(`http://localhost/api/accounting/locations/${oldMarket.id}/restore`, () =>
      HttpResponse.json(
        {
          error_code: 'NAME_ALREADY_EXISTS',
          message: 'Name already exists',
        } satisfies components['schemas']['ErrorResponse'],
        { status: 409 },
      ),
    ),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });

  // act
  await user.click(await within(list).findByRole('button', { name: 'Restore' }));

  // assert
  const restoreForm = await screen.findByRole('form', { name: 'Restore location' });
  const name = within(restoreForm).getByRole('textbox', { name: 'Name' });
  expect(name).toHaveValue('Old market');
  await vi.waitFor(() => {
    expect(name).toHaveAccessibleDescription('An active location already has this name');
  });
  expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
});

test('shows the error notification when a restore fails for another reason', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([oldMarket])),
    ),
    http.post(`http://localhost/api/accounting/locations/${oldMarket.id}/restore`, () =>
      HttpResponse.json(
        {
          error_code: 'ENTITY_NOT_FOUND',
          message: 'Location not found',
        } satisfies components['schemas']['ErrorResponse'],
        { status: 404 },
      ),
    ),
  );
  render(<Component />, { initialEntries: ['/locations'] });
  const list = await screen.findByRole('region', { name: 'Locations' });

  // act
  await user.click(await within(list).findByRole('button', { name: 'Restore' }));

  // assert
  expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Restore location' })).not.toBeInTheDocument();
});

test('shows the transactions of the chosen location beside the list', async () => {
  // arrange
  const requestedLocationIds: string[] = [];
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, coffeeLab])),
    ),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedLocationIds.push(new URL(request.url).searchParams.getAll('location_ids').join());
      return HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, { initialEntries: [`/locations?location=${coffeeLab.id}`] });

  // assert
  const transactions = await screen.findByRole('region', { name: 'Transactions of Coffee Lab' });
  expect(within(transactions).getByText('Location · recent transactions')).toBeInTheDocument();
  expect(within(transactions).getByRole('link', { name: 'All' })).toHaveAttribute(
    'href',
    `/transactions?location_ids=${coffeeLab.id}`,
  );
  expect(
    await within(transactions).findByText('No transactions at this location yet'),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Coffee Lab' })).toHaveAttribute('aria-current', 'true');
  expect(requestedLocationIds).toEqual([coffeeLab.id]);
});

test('names the chosen location in the heading of its transactions and not in their rows', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, coffeeLab])),
    ),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [sparPurchase],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/locations?location=${spar.id}`] });

  // assert
  const transactions = await screen.findByRole('region', { name: 'Transactions of Spar' });
  expect(within(transactions).getByRole('heading', { name: 'Spar' })).toBeInTheDocument();
  expect(await within(transactions).findByRole('listitem')).toHaveTextContent(
    'Groceries-$42.80Wallet',
  );
  expect(within(transactions).getAllByText('Spar')).toHaveLength(1);
});

test('does not load an inline transaction feed on a phone', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 390);
  let transactionRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, coffeeLab])),
    ),
    http.get('http://localhost/api/accounting/transactions', () => {
      transactionRequestCount += 1;
      return HttpResponse.json(null, { status: 400 });
    }),
  );

  // act
  render(<Component />, { initialEntries: [`/locations?location=${coffeeLab.id}`] });

  // assert
  const list = await screen.findByRole('region', { name: 'Locations' });
  expect(await within(list).findByText('Spar')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Transactions of/ })).not.toBeInTheDocument();
  expect(transactionRequestCount).toBe(0);
});

test('shows an empty state instead of the list when there are no locations', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([])),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/locations'] });

  // assert
  expect(await screen.findByText('No locations yet')).toBeInTheDocument();
  expect(screen.getByText('Add the places you pay at, like a shop or a café.')).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: 'Locations' })).not.toBeInTheDocument();
});

test.each([
  { action: 'Edit', entry: spar, role: 'form', sheetName: 'Edit location' },
  { action: 'Delete', entry: spar, role: 'alertdialog', sheetName: 'Delete this location?' },
  { action: 'Restore', entry: oldMarket, role: 'form', sheetName: 'Restore location' },
] as const)(
  'keeps $sheetName closed when its location comes back after a search hid it',
  async ({ action, entry, role, sheetName }) => {
    // arrange
    const user = userEvent.setup();
    server.use(
      http.get('http://localhost/api/accounting/locations', ({ request }) => {
        const searchTerm = new URL(request.url).searchParams.get('search_term');
        return HttpResponse.json(readLocationPage(searchTerm === null ? [entry] : [coffeeLab]));
      }),
      http.post('http://localhost/api/accounting/locations/:id/restore', () =>
        HttpResponse.json(
          {
            error_code: 'NAME_ALREADY_EXISTS',
            message: 'This name is already taken',
          } satisfies components['schemas']['ErrorResponse'],
          { status: 409 },
        ),
      ),
    );
    const { router } = render(<Component />, { initialEntries: ['/locations'] });
    const list = await screen.findByRole('region', { name: 'Locations' });
    await user.click(await within(list).findByRole('button', { name: action }));
    expect(await screen.findByRole(role, { name: sheetName })).toBeInTheDocument();
    await act(() => router.navigate('/locations?search=Coffee'));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: 'Locations' })).toHaveTextContent(coffeeLab.name);
    });
    expect(screen.queryByRole(role, { name: sheetName })).not.toBeInTheDocument();

    // act
    await act(() => router.navigate(-1));

    // assert
    expect(await screen.findByRole('region', { name: 'Locations' })).toHaveTextContent(entry.name);
    expect(screen.queryByRole(role, { name: sheetName })).not.toBeInTheDocument();
  },
);

test('shows the chosen transaction of a location with the location as plain text and drops it when another location is chosen on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  server.use(
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json({
        currencies: [
          { key: 'EUR', label: 'Euro', minor_units: 2 },
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
        transaction_types: [{ key: 'EXPENSE', label: 'Expense' }],
        transaction_orders: [],
      } satisfies components['schemas']['AccountingDictionaries']),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, coffeeLab])),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ items: [wallet], total: 1, page: 1, size: 100, pages: 1 }),
    ),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const items =
        new URL(request.url).searchParams.getAll('location_ids').join() === spar.id
          ? [sparPurchase]
          : [];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${sparPurchase.id}`, () =>
      HttpResponse.json(sparPurchase),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [
      `/locations?account=${groceries.id}&location=${spar.id}&transaction=${sparPurchase.id}`,
    ],
  });

  // assert
  const transactionDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(await within(transactionDetails).findByRole('link', { name: 'Wallet' })).toHaveAttribute(
    'href',
    `/locations?account=${groceries.id}&location=${spar.id}&transaction=${sparPurchase.id}&entry=account.${wallet.id}`,
  );
  expect(within(transactionDetails).getByRole('link', { name: 'Groceries' })).toHaveAttribute(
    'href',
    `/locations?account=${groceries.id}&location=${spar.id}&transaction=${sparPurchase.id}&entry=account.${groceries.id}`,
  );
  expect(within(transactionDetails).getByText('Spar')).toBeInTheDocument();
  expect(within(transactionDetails).queryByRole('link', { name: 'Spar' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Location details' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();

  // act
  await user.click(screen.getByRole('link', { name: 'Coffee Lab' }));

  // assert
  expect(
    await screen.findByRole('region', { name: 'Transactions of Coffee Lab' }),
  ).toBeInTheDocument();
  const searchParams = new URLSearchParams(router.state.location.search);
  expect(searchParams.get('location')).toBe(coffeeLab.id);
  expect(searchParams.get('account')).toBe(groceries.id);
  expect(searchParams.get('transaction')).toBeNull();
});

test('drops the chosen transaction when Deleted changes the list', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json(readLocationPage([spar, coffeeLab])),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/locations?location=${spar.id}&transaction=${sparPurchase.id}`],
  });

  // act
  await user.click(await screen.findByRole('switch', { name: 'Deleted' }));

  // assert
  await waitFor(() => {
    expect(new URLSearchParams(router.state.location.search).get('transaction')).toBeNull();
  });
  expect(new URLSearchParams(router.state.location.search).get('location')).toBe(spar.id);
});

test('shows the list skeleton instead of the previous locations while a search loads', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/locations', async ({ request }) => {
      if (new URL(request.url).searchParams.has('search_term')) {
        await delay('infinite');
      }
      return HttpResponse.json(readLocationPage([spar, coffeeLab]));
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/locations'] });
  await waitFor(() => {
    expect(screen.getByRole('region', { name: 'Locations' })).toHaveTextContent(spar.name);
  });

  // act
  await act(() => router.navigate('/locations?search=Coffee'));

  // assert
  const list = screen.getByRole('region', { name: 'Locations' });
  expect(list).toHaveAttribute('aria-busy', 'true');
  expect(list).not.toHaveTextContent(spar.name);
  expect(screen.queryByText('No locations match this search')).not.toBeInTheDocument();
});
