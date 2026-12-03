import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { Component } from './transactions';

const dailyAccountType = {
  id: 'ad4eb0d2-d84b-4131-8d5b-041fae56fbad',
  name: 'Everyday account',
  kind: 'MONEY_ACCOUNT',
  is_default: true,
} satisfies components['schemas']['Classification'];

const spendingType = {
  id: 'e00cf2fc-b333-4b78-bde4-1b0a20f41e3e',
  name: 'Everyday costs',
  kind: 'EXPENSE_CATEGORY',
  is_default: true,
} satisfies components['schemas']['Classification'];

const wallet = {
  name: 'Wallet',
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a03',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '412.50',
  currency: 'USD',
  color: null,
  classification_id: dailyAccountType.id,
  base_currency_rate: '1',
  status: 'ACTIVE',
  base_currency_balance: '412.50',
} satisfies components['schemas']['Account'];

const category = {
  ...wallet,
  name: 'Groceries',
  id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  kind: 'EXPENSE',
  currency: null,
  classification_id: spendingType.id,
} satisfies components['schemas']['Account'];

const cafes = {
  ...category,
  name: 'Cafes',
  id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e60',
  description: 'Client meetings',
  category_purpose: 'INCOME_COST',
} satisfies components['schemas']['Account'];

const walletPosting = {
  id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
  amount: '-42.80',
  currency: 'USD',
  base_amount: '-42.80',
  account: wallet,
} satisfies components['schemas']['Posting'];

const categoryPosting = {
  id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
  amount: '42.80',
  currency: 'USD',
  base_amount: '42.80',
  account: category,
} satisfies components['schemas']['Posting'];

const expense = {
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c40',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  transaction_date: '2026-10-20',
  comment: null,
  base_currency_amount: '42.80',
  location: null,
  income_period: null,
  transaction_type: 'EXPENSE',
  status: 'ACTIVE',
  created_at: '2026-10-20T09:00:00Z',
  updated_at: '2026-10-20T09:00:00Z',
  postings: [walletPosting, categoryPosting],
} satisfies components['schemas']['Transaction'];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 12));
  // 768 px of jsdom's window over 52 px rows give pages of 15
  document.documentElement.style.fontSize = '16px';
  document.documentElement.style.setProperty('--size-transaction-row', '3.25rem');
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json([
        dailyAccountType,
        {
          ...dailyAccountType,
          id: 'ad4eb0d2-d84b-4131-8d5b-041fae56fbae',
          name: 'Savings',
          is_default: false,
        },
      ]),
    ),
    http.get('http://localhost/api/accounting/classifications/EXPENSE_CATEGORY', () =>
      HttpResponse.json([
        spendingType,
        {
          ...spendingType,
          id: 'e00cf2fc-b333-4b78-bde4-1b0a20f41e3f',
          name: 'Periodic',
          is_default: false,
        },
      ]),
    ),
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
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json({
        currencies: [
          { key: 'EUR', label: 'Euro', minor_units: 2 },
          { key: 'JPY', label: 'Japanese Yen', minor_units: 0 },
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
        category_purposes: [{ key: 'INCOME_COST', label: 'Income costs' }],
        transaction_types: [
          { key: 'EXPENSE', label: 'Expense' },
          { key: 'INCOME', label: 'Income' },
          { key: 'TRANSFER', label: 'Transfer' },
          { key: 'ADJUSTMENT', label: 'Adjustment' },
        ],
        transaction_orders: [
          { key: 'transaction_date:desc', label: 'Newest first' },
          { key: 'transaction_date:asc', label: 'Oldest first' },
          { key: 'base_currency_amount:desc', label: 'Largest first' },
          { key: 'base_currency_amount:asc', label: 'Smallest first' },
        ],
      } satisfies components['schemas']['AccountingDictionaries']),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      const kinds = searchParams.getAll('kinds');
      const items = kinds.includes('ASSET')
        ? [wallet]
        : kinds.includes('EXPENSE')
          ? [category, cafes]
          : [];
      return searchParams.get('order') === 'recent_use'
        ? HttpResponse.json({
            items,
            total: items.length,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Account_'])
        : HttpResponse.json(null, { status: 400 });
    }),
    http.get('http://localhost/api/accounting/locations', ({ request }) =>
      new URL(request.url).searchParams.get('order') === 'recent_use'
        ? HttpResponse.json({
            items: [],
            total: 0,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Location_'])
        : HttpResponse.json(null, { status: 400 }),
    ),
    // the details of the first money account of the shown transaction
    http.get('http://localhost/api/accounting/accounts/:accountId', ({ params }) =>
      params['accountId'] === wallet.id
        ? HttpResponse.json(wallet)
        : HttpResponse.json(
            { error_code: 'NOT_FOUND', message: 'Account not found' },
            { status: 404 },
          ),
    ),
    // the details of the top row, which show while no transaction is chosen
    http.get('http://localhost/api/accounting/transactions/:transactionId', ({ params }) =>
      HttpResponse.json({
        ...expense,
        id: String(params['transactionId']),
      } satisfies components['schemas']['Transaction']),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute('style');
});

test('loads the next page of the whole history when the end of the list comes into view', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      const isFeedQuery =
        searchParams.get('size') === '15' &&
        searchParams.get('date_to') === '2026-10-20' &&
        !searchParams.has('date_from');
      if (!isFeedQuery) {
        return HttpResponse.json(null, { status: 400 });
      }

      return searchParams.get('page') === '1'
        ? HttpResponse.json({
            items: [expense],
            total: 2,
            page: 1,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_'])
        : HttpResponse.json({
            items: [
              {
                ...expense,
                id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
                postings: [
                  { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
                  { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
                ],
              },
            ],
            total: 2,
            page: 2,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />);

  // assert
  const transactions = await screen.findByRole('region', { name: 'Transactions' });
  expect(await within(transactions).findByText('Cafes')).toBeInTheDocument();
  expect(within(transactions).getByText('Groceries')).toBeInTheDocument();
  expect(within(transactions).getAllByRole('heading', { name: 'Today' })).toHaveLength(1);
  expect(within(transactions).getByText('-$47.30')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Transactions, 2 transactions' }),
  ).toBeInTheDocument();
});

test('shows a transaction moved to the next page once and the latest total', async () => {
  // arrange
  // a transaction added before page 2 loads pushes the last row of page 1 onto page 2
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) =>
      new URL(request.url).searchParams.get('page') === '1'
        ? HttpResponse.json({
            items: [expense],
            total: 2,
            page: 1,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_'])
        : HttpResponse.json({
            items: [
              expense,
              {
                ...expense,
                id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
                postings: [
                  { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
                  { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
                ],
              },
            ],
            total: 3,
            page: 2,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const transactions = await screen.findByRole('region', { name: 'Transactions' });
  expect(await within(transactions).findByText('Cafes')).toBeInTheDocument();
  expect(within(transactions).getAllByText('Groceries')).toHaveLength(1);
  expect(within(transactions).getByText('-$47.30')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Transactions, 3 transactions' }),
  ).toBeInTheDocument();
});

test('stops loading after the next page fails until Try again is pressed', async () => {
  // arrange
  const user = userEvent.setup();
  let nextPageRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      if (new URL(request.url).searchParams.get('page') === '1') {
        return HttpResponse.json({
          items: [expense],
          total: 2,
          page: 1,
          size: 15,
          pages: 2,
        } satisfies components['schemas']['Page_Transaction_']);
      }

      nextPageRequestCount += 1;
      return nextPageRequestCount === 1
        ? HttpResponse.json(null, { status: 400 })
        : HttpResponse.json({
            items: [
              {
                ...expense,
                id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
                postings: [
                  { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
                  { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
                ],
              },
            ],
            total: 2,
            page: 2,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  expect(await screen.findByText("Couldn't load more")).toBeInTheDocument();
  expect(nextPageRequestCount).toBe(1);

  // act
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  // assert
  expect(await screen.findByText('Cafes')).toBeInTheDocument();
  expect(screen.queryByText("Couldn't load more")).not.toBeInTheDocument();
  expect(nextPageRequestCount).toBe(2);
});

test('shows the empty state without transactions', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 15,
        pages: 0,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Transactions, 0 transactions' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('list')).not.toBeInTheDocument();
});

test('keeps Filters disabled and the transaction card busy while the accounts load', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', async () => {
      await delay('infinite');
    }),
    http.get('http://localhost/api/accounting/accounts', async () => {
      await delay('infinite');
    }),
  );

  // act
  render(<Component />);

  // assert
  // The card stays busy while Filters waits for the accounts.
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(details).toHaveAttribute('aria-busy', 'true');
  expect(within(details).getByText('Location')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeDisabled();
});

test('shows a busy list while the first page loads', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', async () => {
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
  expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
});

test('applies every type toggle immediately and lists all types in the summary', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedTypes: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedTypes.push(new URL(request.url).searchParams.getAll('transaction_types'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const typeFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.click(within(typeFilter).getByRole('checkbox', { name: 'Expense' }));
  await user.click(within(typeFilter).getByRole('checkbox', { name: 'Transfer' }));

  // act

  // assert
  expect(
    await screen.findByRole('button', { name: 'Edit filters: Expense, Transfer' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedTypes).toEqual([[], ['EXPENSE'], ['EXPENSE', 'TRANSFER']]);
  });
});

test('applies account choices on the list screen and keeps them in the summary', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedAccountIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Accounts/ }));
  const accountFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(await within(accountFilter).findByText('Everyday account · USD')).toBeInTheDocument();
  await user.type(
    within(accountFilter).getByRole('searchbox', { name: 'Search accounts' }),
    'everyday',
  );
  await user.click(within(accountFilter).getByRole('checkbox', { name: /Wallet/ }));
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Categories/ }));
  const categoryFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.click(within(categoryFilter).getByRole('checkbox', { name: /^Cafes/ }));

  // act

  // assert
  expect(await screen.findByRole('button', { name: /^Edit filters:.*Cafes/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Edit filters:.*Wallet/ })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedAccountIds).toEqual([[], [wallet.id], [wallet.id, cafes.id]]);
  });
});

test('lists categories in recent order with types from the configured set', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);

  // act
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Categories/ }));

  // assert
  const checkboxes = within(screen.getByRole('dialog', { name: 'Filters' })).getAllByRole(
    'checkbox',
  );
  await within(screen.getByRole('dialog', { name: 'Filters' })).findByText(
    'Everyday costs · Income costs',
  );
  // Both categories share one type, and a second type exists in the configured set.
  // Groceries before Cafes, as the list answers, not by name
  expect(checkboxes).toHaveLength(2);
  expect(checkboxes[0]).toHaveAccessibleName('Groceries Everyday costs');
  expect(checkboxes[1]).toHaveAccessibleName('Cafes Client meetings Everyday costs · Income costs');
});

test('clears the income sources when categories are applied', async () => {
  // arrange
  const user = userEvent.setup();
  const salary = {
    ...category,
    name: 'Salary',
    id: '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f60',
    kind: 'INCOME',
  } satisfies components['schemas']['Account'];
  const requestedAccountIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const kinds = new URL(request.url).searchParams.getAll('kinds');
      const items = kinds.includes('INCOME')
        ? [salary]
        : kinds.includes('EXPENSE')
          ? [category, cafes]
          : [wallet];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />, { initialEntries: [`/transactions?income_source_ids=${salary.id}`] });
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Categories/ }));
  const categoryFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(
    within(categoryFilter).getByText('Choosing categories clears the income sources filter.'),
  ).toBeInTheDocument();
  await user.click(within(categoryFilter).getByRole('checkbox', { name: /^Cafes/ }));

  // act

  // assert
  expect(await screen.findByRole('button', { name: /^Edit filters:.*Cafes/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedAccountIds).toEqual([[salary.id], [cafes.id]]);
  });
});

test('drops the income sources of a URL that also has categories', async () => {
  // arrange
  const salary = {
    ...category,
    name: 'Salary',
    id: '2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f60',
    kind: 'INCOME',
  } satisfies components['schemas']['Account'];
  const requestedAccountIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const kinds = new URL(request.url).searchParams.getAll('kinds');
      const items = kinds.includes('INCOME')
        ? [salary]
        : kinds.includes('EXPENSE')
          ? [category, cafes]
          : [wallet];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, {
    initialEntries: [`/transactions?category_ids=${cafes.id}&income_source_ids=${salary.id}`],
  });

  // assert
  expect(await screen.findByRole('button', { name: /^Edit filters:.*Cafes/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  expect(requestedAccountIds).toEqual([[cafes.id]]);
});

const deletedWallet = {
  ...wallet,
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a04',
  status: 'DELETED',
} satisfies components['schemas']['Account'];

const deletedGroceries = {
  ...category,
  id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e61',
  status: 'DELETED',
} satisfies components['schemas']['Account'];

// a full page of active money accounts, which the deleted ones must not take slots of
const pageOfCards = Array.from({ length: 99 }, (_, index) => ({
  ...wallet,
  name: `Card ${String(index + 1)}`,
  id: `7f0c2f4e-8c1a-4b9e-9d1f-${String(index).padStart(12, '0')}`,
})) satisfies components['schemas']['Account'][];

test.each([
  {
    kind: 'money account',
    param: 'account_ids',
    list: /^Accounts/,
    deleted: deletedWallet,
    active: wallet,
    checkboxCount: 101,
  },
  {
    kind: 'category',
    param: 'category_ids',
    list: /^Categories/,
    deleted: deletedGroceries,
    active: category,
    checkboxCount: 3,
  },
])(
  'filters by a deleted $kind of the URL and marks it apart from the active one of its name',
  async ({ param, list, deleted, active, checkboxCount }) => {
    // arrange
    const user = userEvent.setup();
    const unknownId = '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';
    const requestedAccountIds: string[][] = [];
    const requestedDetailIds: string[] = [];
    server.use(
      http.get('http://localhost/api/accounting/accounts', ({ request }) => {
        const searchParams = new URL(request.url).searchParams;
        const kinds = searchParams.getAll('kinds');
        const items = kinds.includes('ASSET')
          ? [wallet, ...pageOfCards]
          : kinds.includes('EXPENSE')
            ? [category, cafes]
            : [];
        return searchParams.has('statuses')
          ? HttpResponse.json(null, { status: 400 })
          : HttpResponse.json({
              items,
              total: items.length,
              page: 1,
              size: 100,
              pages: 1,
            } satisfies components['schemas']['Page_Account_']);
      }),
      http.get('http://localhost/api/accounting/accounts/:accountId', ({ params }) => {
        const accountId = String(params['accountId']);
        requestedDetailIds.push(accountId);
        const account = [deletedWallet, deletedGroceries].find((item) => item.id === accountId);
        return account === undefined
          ? HttpResponse.json(
              { error_code: 'NOT_FOUND', message: 'Account not found' },
              { status: 404 },
            )
          : HttpResponse.json(account);
      }),
      http.get('http://localhost/api/accounting/transactions', ({ request }) => {
        requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
        return HttpResponse.json({
          items: [expense],
          total: 1,
          page: 1,
          size: 15,
          pages: 1,
        } satisfies components['schemas']['Page_Transaction_']);
      }),
    );
    render(<Component />, {
      initialEntries: [`/transactions?${param}=${deleted.id}&${param}=${unknownId}`],
    });
    expect(
      await screen.findByRole('button', { name: `Edit filters: ${deleted.name}, deleted` }),
    ).toBeInTheDocument();

    // act
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
      await user.click(screen.getByRole('button', { name: 'Back to filters' }));
    }
    await user.click(screen.getByRole('button', { name: list }));

    // assert
    const picker = screen.getByRole('dialog', { name: 'Filters' });
    expect(
      within(picker).getByRole('checkbox', { name: new RegExp(`^${deleted.name}, deleted`) }),
    ).toBeChecked();
    expect(
      within(picker).getByRole('checkbox', { name: new RegExp(`^${active.name} `) }),
    ).not.toBeChecked();
    // the whole active page and the chosen deleted entry
    expect(within(picker).getAllByRole('checkbox')).toHaveLength(checkboxCount);
    expect(requestedAccountIds).toEqual([[deleted.id]]);
    expect([...new Set(requestedDetailIds)].sort()).toEqual([deleted.id, unknownId].sort());
  },
);

test('does not list the whole history when an account of the URL fails to load', async () => {
  // arrange
  const requestedAccountIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts/:accountId', () =>
      HttpResponse.json({ message: 'Server error' }, { status: 500 }),
    ),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, { initialEntries: [`/transactions?account_ids=${deletedWallet.id}`] });

  // assert
  expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  expect(requestedAccountIds).toEqual([]);
});

test('keeps an unticked deleted account in the picker until Filters closes', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedAccountIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      const kinds = searchParams.getAll('kinds');
      const items = kinds.includes('ASSET')
        ? [wallet]
        : kinds.includes('EXPENSE')
          ? [category, cafes]
          : [];
      return searchParams.has('statuses')
        ? HttpResponse.json(null, { status: 400 })
        : HttpResponse.json({
            items,
            total: items.length,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Account_']);
    }),
    http.get('http://localhost/api/accounting/accounts/:accountId', ({ params }) => {
      const accountId = String(params['accountId']);
      const account = [deletedWallet, deletedGroceries].find((item) => item.id === accountId);
      return account === undefined
        ? HttpResponse.json(
            { error_code: 'NOT_FOUND', message: 'Account not found' },
            { status: 404 },
          )
        : HttpResponse.json(account);
    }),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedAccountIds.push(new URL(request.url).searchParams.getAll('account_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />, { initialEntries: [`/transactions?account_ids=${deletedWallet.id}`] });
  await user.click(await screen.findByRole('button', { name: /^Edit filters:/ }));
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Accounts/ }));
  const picker = screen.getByRole('dialog', { name: 'Filters' });

  // act
  await user.click(within(picker).getByRole('checkbox', { name: /^Wallet, deleted/ }));

  // assert
  await waitFor(() => {
    expect(requestedAccountIds).toEqual([[deletedWallet.id], []]);
  });
  expect(within(picker).getByRole('checkbox', { name: /^Wallet, deleted/ })).not.toBeChecked();

  // act
  await user.click(within(picker).getByRole('checkbox', { name: /^Wallet, deleted/ }));

  // assert
  expect(within(picker).getByRole('checkbox', { name: /^Wallet, deleted/ })).toBeChecked();
  expect(
    await screen.findByRole('button', { name: 'Edit filters: Wallet, deleted' }),
  ).toBeInTheDocument();

  // act
  await user.click(within(picker).getByRole('checkbox', { name: /^Wallet, deleted/ }));
  await user.click(screen.getByRole('button', { name: /^Show/ }));
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Accounts/ }));

  // assert
  expect(
    within(screen.getByRole('dialog', { name: 'Filters' })).queryByRole('checkbox', {
      name: /^Wallet, deleted/,
    }),
  ).not.toBeInTheDocument();
});

test('loads the list without waiting for the accounts when no account is filtered', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', async () => {
      await delay('infinite');
      return HttpResponse.json(null);
    }),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByText('Groceries')).toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Filters' })).not.toBeInTheDocument();
});

test('shows a note instead of the list for a kind without accounts', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);

  // act
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Income sources/ }));

  // assert
  const incomeSourceFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(within(incomeSourceFilter).getByText('No income sources yet.')).toBeInTheDocument();
  expect(
    within(incomeSourceFilter).queryByRole('button', { name: 'Apply' }),
  ).not.toBeInTheDocument();
});

test('requests the checked locations in the order of their recent use', async () => {
  // arrange
  const user = userEvent.setup();
  const market = {
    name: 'Market',
    user_id: expense.user_id,
    id: '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d90',
    status: 'ACTIVE',
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
  } satisfies components['schemas']['Location'];
  const bakery = {
    ...market,
    name: 'Bakery',
    id: '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d91',
  } satisfies components['schemas']['Location'];
  const requestedLocationIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({
        items: [market, bakery],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Location_']),
    ),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedLocationIds.push(new URL(request.url).searchParams.getAll('location_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Locations/ }));
  const locationFilter = screen.getByRole('dialog', { name: 'Filters' });
  const checkboxes = within(locationFilter).getAllByRole('checkbox');
  // Market before Bakery, as the list answers, not by name
  expect(checkboxes).toHaveLength(2);
  expect(checkboxes[0]).toHaveAccessibleName('Market');
  expect(checkboxes[1]).toHaveAccessibleName('Bakery');
  await user.click(within(locationFilter).getByRole('checkbox', { name: 'Bakery' }));

  // act

  // assert
  expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedLocationIds).toEqual([[], [bakery.id]]);
  });
});

test('filters by a location of the URL that is not in the list once and drops an invalid one', async () => {
  // arrange
  const deletedLocationId = '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d92';
  let requestedSearch = '';
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedSearch = new URL(request.url).search;
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, {
    initialEntries: [
      `/transactions?location_ids=market&location_ids=${deletedLocationId.toUpperCase()}&location_ids=${deletedLocationId}`,
    ],
  });

  // assert
  expect(await screen.findByRole('button', { name: 'Filters' })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedSearch).toBe(
      `?location_ids=${deletedLocationId}&size=15&date_to=2026-10-20&page=1`,
    );
  });
});

test('shows the transactions of one import from the URL', async () => {
  // arrange
  const importId = '3245dc7e-cacd-4b04-9fb0-e51668e4644b';
  let requestedSearch = '';
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedSearch = new URL(request.url).search;
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, {
    initialEntries: [`/transactions?import_ids=not-an-id&import_ids=${importId.toUpperCase()}`],
  });

  // assert
  expect(await screen.findByText(/From an import/)).toBeVisible();
  await waitFor(() => {
    expect(requestedSearch).toBe(`?import_ids=${importId}&size=15&date_to=2026-10-20&page=1`);
  });
});

test('clears a location of the URL that is not in the list from the panel', async () => {
  // arrange
  const user = userEvent.setup();
  const deletedLocationId = '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d92';
  const requestedLocationIds: string[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedLocationIds.push(new URL(request.url).searchParams.getAll('location_ids'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />, { initialEntries: [`/transactions?location_ids=${deletedLocationId}`] });
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Locations/ }));
  const locationFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(within(locationFilter).getByText('No locations yet.')).toBeInTheDocument();

  // act
  await user.click(within(locationFilter).getByRole('button', { name: 'Clear' }));

  // assert
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedLocationIds).toEqual([[deletedLocationId], []]);
  });
});

test('shows a note instead of the list without locations', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);

  // act
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Locations/ }));

  // assert
  const locationFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(within(locationFilter).getByText('No locations yet.')).toBeInTheDocument();
  expect(within(locationFilter).queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
});

test('requests the period typed in its dates', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedPeriods: (string | null)[][] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      requestedPeriods.push([searchParams.get('date_from'), searchParams.get('date_to')]);
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const periodFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.type(within(periodFilter).getByLabelText('From'), '01102026');

  // act

  // assert
  expect(
    await screen.findByRole('button', { name: 'Edit filters: From 01.10.2026' }),
  ).toBeInTheDocument();
  await waitFor(() => {
    expect(requestedPeriods).toEqual([
      [null, '2026-10-20'],
      ['2026-10-01', '2026-10-20'],
    ]);
  });
});

test('keeps the amount filter open on an invalid amount', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const amountFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.type(within(amountFilter).getByLabelText('From, USD'), '500');
  await user.type(within(amountFilter).getByLabelText('To, USD'), '.');

  // act

  // assert
  expect(
    await within(amountFilter).findByText('Enter an amount such as 100 or 99.50.'),
  ).toBeInTheDocument();
  expect(within(amountFilter).getByLabelText('To, USD')).toHaveAttribute('aria-invalid', 'true');
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('shows the rows without days and with their dates when sorted by amount', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const isAmountOrder =
        new URL(request.url).searchParams.get('orders') === 'base_currency_amount:desc';
      return HttpResponse.json({
        items: isAmountOrder ? [expense] : [],
        total: isAmountOrder ? 1 : 0,
        page: 1,
        size: 15,
        pages: isAmountOrder ? 1 : 0,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  // act
  await user.click(screen.getByRole('button', { name: /^Largest first/ }));

  // assert
  const transactions = await screen.findByRole('region', { name: 'Transactions' });
  expect(await within(transactions).findByText('Groceries')).toBeInTheDocument();
  expect(within(transactions).getByText('Today')).toBeInTheDocument();
  expect(within(transactions).queryByRole('heading')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit filters: Largest first' })).toBeInTheDocument();
});

test.each([
  { baseCurrency: 'JPY', param: '100.00', amount: '100', summary: 'Over ¥100' },
  { baseCurrency: 'USD', param: '100', amount: '100.00', summary: 'Over $100' },
  { baseCurrency: 'USD', param: '99.500', amount: '99.50', summary: 'Over $99.50' },
])(
  'requests the URL amount $param of a $baseCurrency base as $amount',
  async ({ baseCurrency, param, amount, summary }) => {
    // arrange
    const requestedAmounts: (string | null)[] = [];
    server.use(
      http.get('http://localhost/api/user/me', () =>
        HttpResponse.json({
          id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
          username: 'nikita',
          avatar: null,
          registration_provider: 'GOOGLE',
          base_currency: baseCurrency,
          external_users: [],
        } satisfies components['schemas']['User']),
      ),
      http.get('http://localhost/api/accounting/transactions', ({ request }) => {
        requestedAmounts.push(new URL(request.url).searchParams.get('base_currency_amount_from'));
        return HttpResponse.json({
          items: [expense],
          total: 1,
          page: 1,
          size: 15,
          pages: 1,
        } satisfies components['schemas']['Page_Transaction_']);
      }),
    );

    // act
    render(<Component />, {
      initialEntries: [`/transactions?base_currency_amount_from=${param}`],
    });

    // assert
    expect(
      await screen.findByRole('button', { name: `Edit filters: ${summary}` }),
    ).toBeInTheDocument();
    expect(requestedAmounts).toContain(amount);
    expect(requestedAmounts).not.toContain(null);
  },
);

test('resets the filters that match nothing', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const isFiltered = new URL(request.url).searchParams.has('base_currency_amount_from');
      return HttpResponse.json({
        items: isFiltered ? [] : [expense],
        total: isFiltered ? 0 : 1,
        page: 1,
        size: 15,
        pages: isFiltered ? 0 : 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />, {
    initialEntries: ['/transactions?base_currency_amount_from=5000&transaction_types=TRANSFER'],
  });
  expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Edit filters: Transfer · Over $5,000' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('button', { name: 'Edit filters: Transfer · Over $5,000' }),
  ).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));

  // assert
  expect(await screen.findByText('Groceries')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('requests the typed search once it has 3 characters and keeps it in the URL', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedSearchTerms: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedSearchTerms.push(new URL(request.url).searchParams.get('search_term'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/transactions'] });
  await screen.findByText('Groceries');
  const searchField = screen.getByRole('searchbox', { name: 'Search transactions' });
  await user.type(searchField, 'Gr');

  // act
  await user.type(searchField, 'o');

  // assert
  await waitFor(() => {
    expect(requestedSearchTerms).toContain('Gro');
  });
  expect(requestedSearchTerms).not.toContain('Gr');
  expect(new URLSearchParams(router.state.location.search).get('search')).toBe('Gro');
});

test('shows the empty state for a search that matches nothing and clears it on Reset filters', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const isSearched = new URL(request.url).searchParams.has('search_term');
      return HttpResponse.json({
        items: isSearched ? [] : [expense],
        total: isSearched ? 0 : 1,
        page: 1,
        size: 15,
        pages: isSearched ? 0 : 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />, { initialEntries: ['/transactions?search=Rent'] });
  expect(await screen.findByText('Nothing matches these filters')).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Reset filters' }));

  // assert
  expect(await screen.findByText('Groceries')).toBeInTheDocument();
  const searchField = screen.getByRole('searchbox', { name: 'Search transactions' });
  expect(searchField).toHaveValue('');
  expect(searchField).toHaveFocus();
});

test('opens New transaction on an expense and keeps the filters', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: ['/transactions?transaction_types=EXPENSE'],
  });
  await screen.findByText('Groceries');

  // act
  await user.click(screen.getByRole('button', { name: 'New transaction' }));

  // assert
  const searchParams = new URLSearchParams(router.state.location.search);
  expect(searchParams.get('new_transaction')).toBe('EXPENSE');
  expect(searchParams.getAll('transaction_types')).toEqual(['EXPENSE']);
});

test('drops the filters of the URL that are not valid', async () => {
  // arrange
  let requestedSearch = '';
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedSearch = new URL(request.url).search;
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );

  // act
  render(<Component />, {
    initialEntries: [
      '/transactions?date_from=2026-11-01&date_to=2026-10-10&transaction_types=LOAN&transaction_types=INCOME&base_currency_amount_to=0&order=name:desc&account_ids=wallet&account_ids=0f0e0d0c-0b0a-4908-8706-050403020100&category_ids=1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    ],
  });

  // assert
  expect(await screen.findByText('Groceries')).toBeInTheDocument();
  expect(requestedSearch).toBe(
    '?transaction_types=INCOME&account_ids=1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f&size=15&date_to=2026-10-20&page=1',
  );
});

test('closes Filters on a press outside and keeps the applied type', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  await user.click(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('checkbox', {
      name: 'Income',
    }),
  );

  // act
  await user.click(screen.getByRole('heading', { level: 1 }));

  // assert
  expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('clears the typed amounts on Reset', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />, { initialEntries: ['/transactions?base_currency_amount_from=100'] });
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const amountFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.type(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByLabelText('To, USD'),
    '500',
  );

  // act
  await user.click(within(amountFilter).getByRole('button', { name: 'Reset all' }));

  // assert
  expect(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByLabelText('From, USD'),
  ).toHaveValue('');
  expect(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByLabelText('To, USD'),
  ).toHaveValue('');
});

test('opens a recent month with one request and keeps the newer days above it', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedSearches: string[] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      requestedSearches.push(searchParams.toString());
      const isMonthQuery = searchParams.get('date_to') === '2026-09-30';
      const isNewerQuery = searchParams.get('orders') === 'transaction_date:asc';
      return HttpResponse.json({
        items: isMonthQuery
          ? [
              {
                ...expense,
                id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
                transaction_date: '2026-09-14',
                postings: [walletPosting, { ...categoryPosting, account: cafes }],
              },
            ]
          : [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: isNewerQuery || isMonthQuery ? 1 : 3,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  const scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  // act
  await user.click(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('button', {
      name: 'September',
    }),
  );

  // assert
  const septemberDay = await screen.findByRole('heading', { name: 'Mon, 14.09.2026' });
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument();
  expect(
    scrollIntoView.mock.contexts.some(
      (scrolledElement) =>
        scrolledElement instanceof Element && scrolledElement.contains(septemberDay),
    ),
  ).toBe(true);
  expect(
    screen.getByRole('heading', { level: 1, name: 'Transactions, 2 transactions' }),
  ).toBeInTheDocument();
  expect(requestedSearches).toContain('size=15&date_to=2026-09-30&page=1');
  expect(requestedSearches).toContain(
    'size=15&date_from=2026-10-01&date_to=2026-10-20&orders=transaction_date%3Aasc&page=1',
  );
});

test('opens the To date with one request', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedDateTos: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      if (searchParams.get('orders') === null) {
        requestedDateTos.push(searchParams.get('date_to'));
      }

      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const periodFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.clear(within(periodFilter).getByLabelText('To'));
  await user.type(within(periodFilter).getByLabelText('To'), '01032024');

  // act

  // assert
  await waitFor(() => {
    expect(requestedDateTos).toEqual(['2026-10-20', '2024-03-01']);
  });
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('keeps the period open on a date that does not exist', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const periodFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.type(within(periodFilter).getByLabelText('From'), '30022026');

  // act

  // assert
  expect(within(periodFilter).getByLabelText('From')).toHaveValue('30.02.2026');
  expect(await within(periodFilter).findByText('Enter a date as dd.mm.yyyy.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('shows a retry above the month when its newer days fail to load', async () => {
  // arrange
  const user = userEvent.setup();
  let newerRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      if (searchParams.get('orders') === 'transaction_date:asc') {
        newerRequestCount += 1;
        if (newerRequestCount === 1) {
          return HttpResponse.json(null, { status: 500 });
        }
      }

      return HttpResponse.json({
        items:
          searchParams.get('date_to') === '2026-09-30'
            ? [
                {
                  ...expense,
                  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
                  transaction_date: '2026-09-14',
                  postings: [walletPosting, { ...categoryPosting, account: cafes }],
                },
              ]
            : [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  await user.click(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('button', {
      name: 'September',
    }),
  );
  expect(await screen.findByText("Couldn't load newer")).toBeInTheDocument();
  expect(screen.queryByRole('heading', { name: 'Today' })).not.toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Try again' }));

  // assert
  expect(await screen.findByRole('heading', { name: 'Today' })).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Mon, 14.09.2026' })).toBeInTheDocument();
  expect(screen.queryByText("Couldn't load newer")).not.toBeInTheDocument();
  expect(newerRequestCount).toBe(2);
});

test('keeps the period open on a date after today', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  const periodFilter = screen.getByRole('dialog', { name: 'Filters' });
  await user.type(within(periodFilter).getByLabelText('From'), '01122026');

  // act

  // assert
  expect(
    await within(periodFilter).findByText('Pick a date no later than today.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
});

test('shows the selected transaction with its From and To, location and comment', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json({
        ...expense,
        comment: 'Weekly shop',
        location: {
          name: 'Tbilisi',
          user_id: expense.user_id,
          id: '6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d9e',
          status: 'ACTIVE',
          created_at: '2026-10-01T09:00:00Z',
          updated_at: '2026-10-01T09:00:00Z',
        },
        base_currency_amount: '46.70',
        postings: [
          { ...walletPosting, amount: '-42.80', currency: 'EUR', base_amount: '-46.70' },
          { ...categoryPosting, amount: '42.80', currency: 'EUR', base_amount: '46.70' },
        ],
      } satisfies components['schemas']['Transaction']),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(within(details).getByText('Expense · Tue, 20.10.2026')).toBeInTheDocument();
  // the amount of the transaction and of its Wallet posting
  expect(within(details).getAllByText('-€42.80')).toHaveLength(2);
  expect(within(details).getAllByText('≈ -$46.70')).toHaveLength(1);
  expect(within(details).getByText('1 USD = €0.9165')).toBeInTheDocument();
  // From the money account To the category: its mark, name, kind, amount and base-currency value
  expect(within(details).getByRole('region', { name: 'From' })).toHaveTextContent(
    'WWalletEveryday account · USDBalance $412.50-€42.80',
  );
  await waitFor(() => {
    expect(within(details).getByRole('region', { name: 'To' })).toHaveTextContent(
      'GGroceriesEveryday costs+€42.80',
    );
  });
  // the money account and the category open in place of the card
  expect(within(details).getByRole('link', { name: 'Wallet' })).toHaveAttribute(
    'href',
    `/transactions?transaction=${expense.id}&entry=account.${walletPosting.account.id}`,
  );
  expect(within(details).getByRole('link', { name: 'Groceries' })).toHaveAttribute(
    'href',
    `/transactions?transaction=${expense.id}&entry=account.${categoryPosting.account.id}`,
  );
  expect(within(details).getByText('Tbilisi')).toBeInTheDocument();
  expect(within(details).getByText('Weekly shop')).toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: 'Transactions' })).getByRole('link', {
      name: 'Groceries',
    }),
  ).toHaveAttribute('aria-current', 'true');
});

test('opens the account of a posting in place of the transaction and keeps the list', async () => {
  // arrange
  const user = userEvent.setup();
  let feedRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      feedRequestCount += 1;
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });

  // act
  await user.click(await within(details).findByRole('link', { name: 'Wallet' }));

  // assert
  const accountDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(accountDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Transaction details' })).not.toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: 'Transactions' })).getByRole('link', {
      name: 'Groceries',
    }),
  ).toHaveAttribute('aria-current', 'true');
  expect(feedRequestCount).toBe(1);
});

test('shows the details of the top row while no transaction is chosen', async () => {
  // arrange
  const coffee = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
    postings: [
      { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
      { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense, coffee],
        total: 2,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(details).not.toHaveFocus();
  expect(
    within(screen.getByRole('region', { name: 'Transactions' })).getByRole('link', {
      name: 'Groceries',
    }),
  ).not.toHaveAttribute('aria-current');
  // the card is shown alone, without the account of the transaction under it
  expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
});

test.each([
  { kind: 'an expense', postings: [walletPosting, categoryPosting], transactionType: 'EXPENSE' },
  {
    kind: 'a balance adjustment',
    postings: [
      {
        ...categoryPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      { ...walletPosting, amount: '12.00', base_amount: '12.00' },
    ],
    transactionType: 'ADJUSTMENT',
  },
] as const)(
  'shows the account of the top row of $kind beside it on a wide desktop',
  async ({ postings, transactionType }) => {
    // arrange
    vi.stubGlobal('innerWidth', 1440);
    const topTransaction = {
      ...expense,
      transaction_type: transactionType,
      postings: [...postings],
    } satisfies components['schemas']['Transaction'];
    server.use(
      http.get('http://localhost/api/accounting/transactions', () =>
        HttpResponse.json({
          items: [topTransaction],
          total: 1,
          page: 1,
          size: 15,
          pages: 1,
        } satisfies components['schemas']['Page_Transaction_']),
      ),
      http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
        HttpResponse.json(topTransaction),
      ),
    );

    // act
    const { router } = render(<Component />);

    // assert
    expect(await screen.findByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
    const accountDetails = await screen.findByRole('dialog', { name: 'Account details' });
    expect(
      await within(accountDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
    ).toBeInTheDocument();
    expect(
      within(accountDetails).queryByRole('link', { name: 'Transaction' }),
    ).not.toBeInTheDocument();
    expect(router.state.location.search).toBe('');
  },
);

test('opens a location of the card beside the transaction on a wide desktop', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 1440);
  const user = userEvent.setup();
  const spar = {
    name: 'Spar',
    description: 'Near home',
    id: '4a52f0e1-1d7b-4a52-9f3a-0b5c1f0e8d44',
    user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
    status: 'ACTIVE',
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
  } satisfies components['schemas']['Location'];
  const expenseAtSpar = {
    ...expense,
    location: spar,
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expenseAtSpar],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(expenseAtSpar),
    ),
    http.get(`http://localhost/api/accounting/locations/${spar.id}`, () => HttpResponse.json(spar)),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/transactions?transaction=${expense.id}`],
  });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await within(await screen.findByRole('dialog', { name: 'Account details' })).findByRole(
    'heading',
    { level: 2, name: 'Wallet' },
  );

  // act
  await user.click(await within(details).findByRole('link', { name: 'Spar' }));

  // assert
  const locationDetails = await screen.findByRole('dialog', { name: 'Location details' });
  expect(
    await within(locationDetails).findByRole('heading', { level: 2, name: 'Spar' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
  expect(router.state.location.search).toBe(`?transaction=${expense.id}&entry=location.${spar.id}`);
});

test('opens the details of a row and returns to the top row on Close', async () => {
  // arrange
  const user = userEvent.setup();
  let feedRequestCount = 0;
  const coffee = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
    postings: [
      { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
      { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      feedRequestCount += 1;
      return HttpResponse.json({
        items: [expense, coffee],
        total: 2,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${coffee.id}`, () =>
      HttpResponse.json(coffee),
    ),
  );
  render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Cafes' }));
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Cafes' }),
  ).toBeInTheDocument();

  // act
  await user.click(within(details).getByRole('button', { name: 'Close details' }));

  // assert
  const topDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(topDetails).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Cafes' })).toHaveFocus();
  expect(feedRequestCount).toBe(1);
});

test('deletes the transaction after the confirmation and refreshes the list and the accounts', async () => {
  // arrange
  const user = userEvent.setup();
  let isDeleted = false;
  let deletedType: string | null = null;
  let accountRequestCount = 0;
  let detailRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: isDeleted ? [] : [expense],
        total: isDeleted ? 0 : 1,
        page: 1,
        size: 15,
        pages: isDeleted ? 0 : 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () => {
      detailRequestCount += 1;
      return HttpResponse.json(expense);
    }),
    http.delete(`http://localhost/api/accounting/transactions/${expense.id}`, ({ request }) => {
      isDeleted = true;
      deletedType = new URL(request.url).searchParams.get('transaction_type');
      return HttpResponse.json(expense);
    }),
    http.get('http://localhost/api/accounting/accounts', () => {
      accountRequestCount += 1;
      return HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 100,
        pages: 0,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await user.click(await within(details).findByRole('button', { name: 'Delete transaction' }));
  const confirmation = screen.getByRole('alertdialog', { name: 'Delete this transaction?' });
  expect(confirmation).toHaveAccessibleDescription(
    "Groceries, -$42.80 on 20.10.2026. The balances of Wallet and Groceries are recalculated. This can't be undone.",
  );
  const accountRequestsBeforeDelete = accountRequestCount;

  // act
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

  // assert
  expect(await screen.findByText('Nothing here yet')).toBeInTheDocument();
  // the card stays in place with its empty state, since the feed has no transaction
  expect(
    await within(screen.getByRole('dialog', { name: 'Transaction details' })).findByText(
      'No transactions yet',
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(deletedType).toBe('EXPENSE');
  expect(accountRequestCount).toBeGreaterThan(accountRequestsBeforeDelete);
  expect(detailRequestCount).toBe(1);
});

test('shows the top row without a confirmation after the chosen transaction is deleted', async () => {
  // arrange
  const user = userEvent.setup();
  let isDeleted = false;
  const coffee = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
    postings: [
      { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
      { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      const items = isDeleted ? [expense] : [expense, coffee];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${coffee.id}`, () =>
      HttpResponse.json(coffee),
    ),
    http.delete(`http://localhost/api/accounting/transactions/${coffee.id}`, () => {
      isDeleted = true;
      return HttpResponse.json(coffee);
    }),
  );
  render(<Component />);
  // the top row shows first, so its details are loaded before the deletion returns to them
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await within(details).findByRole('heading', { level: 2, name: 'Groceries' });
  await user.click(screen.getByRole('link', { name: 'Cafes' }));
  await within(details).findByRole('heading', { level: 2, name: 'Cafes' });
  await user.click(within(details).getByRole('button', { name: 'Delete transaction' }));
  const confirmation = screen.getByRole('alertdialog', { name: 'Delete this transaction?' });

  // act
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

  // assert
  const topDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(topDetails).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Cafes' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: 'Transactions' })).getByRole('link', {
      name: 'Groceries',
    }),
  ).toHaveFocus();
});

test('forgets the details of a transaction deleted after the details moved to another one', async () => {
  // arrange
  const user = userEvent.setup();
  let isDeleted = false;
  let coffeeDetailRequestCount = 0;
  let finishDeletion: (() => void) | undefined;
  const deletionGate = new Promise<void>((resolve) => {
    finishDeletion = resolve;
  });
  const coffee = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
    postings: [
      { ...walletPosting, amount: '-4.50', base_amount: '-4.50' },
      { ...categoryPosting, amount: '4.50', base_amount: '4.50', account: cafes },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      const items = isDeleted ? [expense] : [expense, coffee];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${coffee.id}`, () => {
      coffeeDetailRequestCount += 1;
      return isDeleted
        ? HttpResponse.json(
            { error_code: 'NOT_FOUND', message: 'Transaction not found' },
            { status: 404 },
          )
        : HttpResponse.json(coffee);
    }),
    http.delete(`http://localhost/api/accounting/transactions/${coffee.id}`, async () => {
      await deletionGate;
      isDeleted = true;
      return HttpResponse.json(coffee);
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/transactions'] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await within(details).findByRole('heading', { level: 2, name: 'Groceries' });
  await user.click(screen.getByRole('link', { name: 'Cafes' }));
  await within(details).findByRole('heading', { level: 2, name: 'Cafes' });
  await user.click(within(details).getByRole('button', { name: 'Delete transaction' }));
  await user.click(
    within(screen.getByRole('alertdialog', { name: 'Delete this transaction?' })).getByRole(
      'button',
      { name: 'Delete' },
    ),
  );
  // the browser's Back shows the top row while the deletion is still on its way
  await router.navigate(-1);
  await within(details).findByRole('heading', { level: 2, name: 'Groceries' });
  finishDeletion?.();
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: 'Cafes' })).not.toBeInTheDocument();
  });

  // act: the user presses the browser's Forward
  await router.navigate(1);

  // assert
  await waitFor(() => {
    expect(coffeeDetailRequestCount).toBe(2);
  });
  const topDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(topDetails).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
});

test('keeps the details open when the deletion is cancelled with Escape', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(expense),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await user.click(await within(details).findByRole('button', { name: 'Delete transaction' }));

  // act
  await user.keyboard('{Escape}');

  // assert
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
  expect(within(details).getByRole('button', { name: 'Delete transaction' })).toHaveFocus();
});

test('keeps the details open when Escape closes a filter', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(expense),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  expect(await screen.findByRole('heading', { level: 2, name: 'Groceries' })).toBeInTheDocument();
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }

  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();

  // act
  await user.keyboard('{Escape}');

  // assert
  expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
});

test('leaves the adjustment account out of the balances the deletion recalculates', async () => {
  // arrange
  const user = userEvent.setup();
  const adjustment = {
    ...expense,
    transaction_type: 'ADJUSTMENT',
    postings: [
      {
        ...categoryPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      { ...walletPosting, amount: '12.00', base_amount: '12.00' },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [adjustment],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(adjustment),
    ),
  );
  render(<Component />, {
    initialEntries: [`/transactions?transaction=${expense.id}`],
  });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });

  // act
  await user.click(await within(details).findByRole('button', { name: 'Delete transaction' }));

  // assert
  expect(
    screen.getByRole('alertdialog', { name: 'Delete this transaction?' }),
  ).toHaveAccessibleDescription(
    "Adjustment, +$12.00 on 20.10.2026. The balance of Wallet is recalculated. This can't be undone.",
  );
});

test('marks the deleted account in the title and blocks Delete with its name', async () => {
  // arrange
  const user = userEvent.setup();
  const transfer = {
    ...expense,
    transaction_type: 'TRANSFER',
    postings: [
      {
        ...walletPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...wallet, status: 'DELETED' },
      },
      {
        ...categoryPosting,
        amount: '12.00',
        base_amount: '12.00',
        account: { ...wallet, name: 'Savings', id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a04' },
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [transfer],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(transfer),
    ),
  );
  render(<Component />, {
    initialEntries: [`/transactions?transaction=${expense.id}`],
  });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });

  // act
  await user.click(await within(details).findByRole('button', { name: 'Delete transaction' }));

  // assert
  expect(
    within(details).getByRole('heading', {
      level: 2,
      name: 'Transfer Wallet, deleted → Savings',
    }),
  ).toBeInTheDocument();
  expect(within(details).getByRole('link', { name: 'Wallet, deleted' })).toBeInTheDocument();
  const deleteButton = within(details).getByRole('button', { name: 'Delete transaction' });
  expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
  expect(deleteButton).toHaveAccessibleDescription('Wallet is deleted.');
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

test('collapses the valuation postings of a transfer into one exchange difference', async () => {
  // arrange
  const savings = {
    ...wallet,
    name: 'Savings',
    id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a04',
    currency: 'EUR',
    balance: '300.00',
  } satisfies components['schemas']['Account'];
  const equity = {
    ...category,
    name: 'Adjustments',
    kind: 'EQUITY',
  } satisfies components['schemas']['Account'];
  const transfer = {
    ...expense,
    transaction_type: 'TRANSFER',
    postings: [
      { ...walletPosting, amount: '-62.39', base_amount: '-62.39' },
      {
        ...categoryPosting,
        amount: '56.18',
        currency: 'EUR',
        base_amount: '62.39',
        account: savings,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a62',
        amount: '0',
        currency: 'EUR',
        base_amount: '0.11',
        account: savings,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a63',
        amount: '0',
        currency: 'USD',
        base_amount: '-0.11',
        account: equity,
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [transfer],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(transfer),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(await within(details).findByRole('region', { name: 'From' })).toHaveTextContent(
    'WWalletEveryday account · USDBalance $412.50-$62.39',
  );
  expect(within(details).getByRole('region', { name: 'To' })).toHaveTextContent(
    'SSavingsEveryday account · EURBalance €300.00+€56.18',
  );
  expect(within(details).queryByText('Adjustments')).not.toBeInTheDocument();
  // the exchange difference and rate, then the empty location and comment
  expect(within(details).getByText('Exchange difference').parentElement).toHaveTextContent(
    'Exchange difference≈ +$0.11Location—Comment—',
  );
});

test('shows an adjustment that grows the balance as one To block', async () => {
  // arrange
  const adjustment = {
    ...expense,
    transaction_type: 'ADJUSTMENT',
    postings: [
      {
        ...categoryPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      { ...walletPosting, amount: '12.00', base_amount: '12.00' },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [adjustment],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(adjustment),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(await within(details).findByRole('region', { name: 'To' })).toHaveTextContent(
    'WWalletEveryday account · USDBalance $412.50+$12.00',
  );
  expect(within(details).queryByRole('region', { name: 'From' })).not.toBeInTheDocument();
  expect(within(details).queryByText('Adjustments')).not.toBeInTheDocument();
});

test('keeps Delete open while only the category of the transaction is deleted', async () => {
  // arrange
  const transaction = {
    ...expense,
    postings: [walletPosting, { ...categoryPosting, account: { ...category, status: 'DELETED' } }],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [transaction],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(transaction),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/transactions?transaction=${expense.id}`],
  });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  const deleteButton = await within(details).findByRole('button', { name: 'Delete transaction' });
  expect(deleteButton).toHaveAttribute('aria-disabled', 'false');
  expect(within(details).queryByText(/ deleted\./)).not.toBeInTheDocument();
});

test('names every deleted money account in the reason Delete is blocked', async () => {
  // arrange
  const transaction = {
    ...expense,
    transaction_type: 'TRANSFER',
    postings: [
      { ...walletPosting, account: { ...wallet, status: 'DELETED' } },
      {
        ...categoryPosting,
        account: {
          ...wallet,
          name: 'Savings',
          id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a04',
          status: 'DELETED',
        },
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [transaction],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(transaction),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/transactions?transaction=${expense.id}`],
  });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  const deleteButton = await within(details).findByRole('button', { name: 'Delete transaction' });
  expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
  expect(deleteButton).toHaveAccessibleDescription('Wallet and Savings are deleted.');
});

test('closes the details of a transaction deleted elsewhere once the tab is shown again', async () => {
  // arrange
  const user = userEvent.setup();
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let isDeleted = false;
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: isDeleted ? [] : [expense],
        total: isDeleted ? 0 : 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      isDeleted
        ? HttpResponse.json(
            { error_code: 'NOT_FOUND', message: 'Transaction not found' },
            { status: 404 },
          )
        : HttpResponse.json(expense),
    ),
  );
  render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Groceries' }));
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  isDeleted = true;

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Transaction details' })).not.toBeInTheDocument();
  });
  expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
});

test('keeps the list on screen when the accounts of the filters fail to refetch', async () => {
  // arrange
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let isFailing = false;
  const user = userEvent.setup();
  let isRenamed = false;
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      isFailing
        ? HttpResponse.json({ message: 'Server error' }, { status: 500 })
        : HttpResponse.json({
            items: [isRenamed ? { ...wallet, name: 'Cash' } : wallet],
            total: 1,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Account_']),
    ),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  expect(await screen.findByRole('link', { name: 'Groceries' })).toBeInTheDocument();
  isFailing = true;

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  // a renamed account after the next return shows that the page stayed and kept refetching
  isFailing = false;
  isRenamed = true;
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  if (screen.queryByRole('dialog', { name: 'Filters' }) === null) {
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
  }
  if (screen.queryByRole('button', { name: 'Back to filters' }) !== null) {
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  }
  await user.click(screen.getByRole('button', { name: /^Accounts/ }));
  const accountFilter = screen.getByRole('dialog', { name: 'Filters' });
  expect(await within(accountFilter).findByRole('checkbox', { name: /Cash/ })).toBeInTheDocument();
});

test('refetches the feed once the tab is shown again at the top of the list', async () => {
  // arrange
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let isAdded = false;
  const addedExpense = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
    postings: [walletPosting, { ...categoryPosting, account: cafes }],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: isAdded ? [addedExpense, expense] : [expense],
        total: isAdded ? 2 : 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  expect(await screen.findByRole('link', { name: 'Groceries' })).toBeInTheDocument();
  isAdded = true;

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  expect(await screen.findByRole('link', { name: 'Cafes' })).toBeInTheDocument();
});

test('saves the edited expense and refreshes the list and its details', async () => {
  // arrange
  const user = userEvent.setup();
  const market = {
    name: 'Central market',
    description: null,
    user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
    id: '9e0f1a2b-2b4f-4e6a-8c7d-5a1d9c3e3c40',
    status: 'ACTIVE',
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
  } satisfies components['schemas']['Location'];
  const storedExpense = {
    ...expense,
    location: market,
  } satisfies components['schemas']['Transaction'];
  const editedExpense = {
    ...storedExpense,
    base_currency_amount: '50.00',
    postings: [
      { ...walletPosting, amount: '-50.00', base_amount: '-50.00' },
      { ...categoryPosting, amount: '50.00', base_amount: '50.00' },
    ],
  } satisfies components['schemas']['Transaction'];
  let isEdited = false;
  let requestBody: unknown = null;
  let feedRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      feedRequestCount += 1;
      return HttpResponse.json({
        items: [isEdited ? editedExpense : storedExpense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(isEdited ? editedExpense : storedExpense),
    ),
    http.put(`http://localhost/api/accounting/transactions/${expense.id}`, async ({ request }) => {
      requestBody = await request.json();
      isEdited = true;
      return HttpResponse.json(editedExpense);
    }),
    http.get('http://localhost/api/accounting/currencies', () =>
      HttpResponse.json([{ key: 'USD', label: 'US dollar', minor_units: 2 }]),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({
        items: [market],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Location_']),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await user.click(await within(details).findByRole('button', { name: 'Edit transaction' }));
  const editForm = await screen.findByRole('dialog', { name: 'Edit transaction' });
  const amount = await within(editForm).findByLabelText('Amount');
  await user.clear(amount);
  await user.type(amount, '50');
  const feedRequestsBeforeSave = feedRequestCount;

  // act
  await user.click(within(editForm).getByRole('button', { name: 'Save changes' }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Edit transaction' })).not.toBeInTheDocument();
  });
  expect(await within(details).findAllByText('-$50.00')).not.toHaveLength(0);
  expect(feedRequestCount).toBeGreaterThan(feedRequestsBeforeSave);
  expect(requestBody).toEqual({
    from_account_id: wallet.id,
    to_account_id: category.id,
    location_id: market.id,
    source_amount: '50.00',
    source_currency: 'USD',
    destination_amount: '50.00',
    destination_currency: 'USD',
    transaction_date: '2026-10-20',
    comment: null,
  });
});

test('saves the adjustment edited from its details and refreshes its details', async () => {
  // arrange
  const user = userEvent.setup();
  const storedAdjustment = {
    ...expense,
    transaction_type: 'ADJUSTMENT',
    location: null,
    base_currency_amount: '12.00',
    postings: [
      {
        ...categoryPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      { ...walletPosting, amount: '12.00', base_amount: '12.00' },
    ],
  } satisfies components['schemas']['Transaction'];
  const editedAdjustment = {
    ...storedAdjustment,
    base_currency_amount: '50.00',
    postings: [
      {
        ...categoryPosting,
        amount: '-50.00',
        base_amount: '-50.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      { ...walletPosting, amount: '50.00', base_amount: '50.00' },
    ],
  } satisfies components['schemas']['Transaction'];
  let isEdited = false;
  let requestBody: unknown = null;
  let requestPath = '';
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [isEdited ? editedAdjustment : storedAdjustment],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(isEdited ? editedAdjustment : storedAdjustment),
    ),
    http.put(
      'http://localhost/api/accounting/accounts/:accountId/adjustment/:transactionId',
      async ({ request }) => {
        requestPath = new URL(request.url).pathname;
        requestBody = await request.json();
        isEdited = true;
        return HttpResponse.json(editedAdjustment);
      },
    ),
    http.get('http://localhost/api/accounting/currencies', () =>
      HttpResponse.json([{ key: 'USD', label: 'US dollar', minor_units: 2 }]),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await user.click(await within(details).findByRole('button', { name: 'Edit transaction' }));
  const editForm = await screen.findByRole('dialog', { name: 'Edit transaction' });
  const amount = await within(editForm).findByLabelText('Amount');
  await user.clear(amount);
  await user.type(amount, '50');

  await waitFor(() => {
    expect(within(editForm).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
  // act
  await user.click(within(editForm).getByRole('button', { name: 'Save changes' }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Edit transaction' })).not.toBeInTheDocument();
  });
  expect(await within(details).findAllByText('+$50.00')).not.toHaveLength(0);
  expect(requestPath).toBe(`/api/accounting/accounts/${wallet.id}/adjustment/${expense.id}`);
  expect(requestBody).toEqual({
    transaction_date: '2026-10-20',
    comment: null,
    amount: '50.00',
    base_currency_amount: null,
  });
});

test('blocks Edit with the name of the deleted account of an adjustment', async () => {
  // arrange
  const user = userEvent.setup();
  const adjustment = {
    ...expense,
    transaction_type: 'ADJUSTMENT',
    location: null,
    postings: [
      {
        ...categoryPosting,
        amount: '-12.00',
        base_amount: '-12.00',
        account: { ...category, name: 'Adjustments', kind: 'EQUITY' },
      },
      {
        ...walletPosting,
        amount: '12.00',
        base_amount: '12.00',
        account: { ...wallet, status: 'DELETED' },
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [adjustment],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(adjustment),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });

  // act
  await user.click(await within(details).findByRole('button', { name: 'Edit transaction' }));

  // assert
  const editButton = within(details).getByRole('button', { name: 'Edit transaction' });
  expect(editButton).toHaveAttribute('aria-disabled', 'true');
  expect(editButton).toHaveAccessibleDescription(
    "Wallet is deleted, so this transaction can't be edited.",
  );
  expect(screen.queryByRole('dialog', { name: 'Edit transaction' })).not.toBeInTheDocument();
});

test('blocks Edit with the name of the deleted location of the transaction', async () => {
  // arrange
  const user = userEvent.setup();
  const transaction = {
    ...expense,
    location: {
      name: 'Central market',
      description: null,
      user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
      id: '9e0f1a2b-2b4f-4e6a-8c7d-5a1d9c3e3c40',
      status: 'DELETED',
      created_at: '2026-10-01T09:00:00Z',
      updated_at: '2026-10-01T09:00:00Z',
    },
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [transaction],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(transaction),
    ),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });

  // act
  await user.click(await within(details).findByRole('button', { name: 'Edit transaction' }));

  // assert
  const editButton = within(details).getByRole('button', { name: 'Edit transaction' });
  expect(editButton).toHaveAttribute('aria-disabled', 'true');
  expect(editButton).toHaveAccessibleDescription(
    "Central market is deleted, so this transaction can't be edited.",
  );
  expect(screen.queryByRole('dialog', { name: 'Edit transaction' })).not.toBeInTheDocument();
});

test('opens the location of a transaction beside it and keeps the list', async () => {
  // arrange
  const user = userEvent.setup();
  const spar = {
    name: 'Spar',
    description: null,
    id: '4a52f0e1-1d7b-4a52-9f3a-0b5c1f0e8d44',
    user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
    status: 'ACTIVE',
    created_at: '2026-10-01T09:00:00Z',
    updated_at: '2026-10-01T09:00:00Z',
  } satisfies components['schemas']['Location'];
  const expenseAtSpar = {
    ...expense,
    location: spar,
  } satisfies components['schemas']['Transaction'];
  let feedRequestCount = 0;
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      feedRequestCount += 1;
      return HttpResponse.json({
        items: [expenseAtSpar],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(expenseAtSpar),
    ),
    http.get(`http://localhost/api/accounting/locations/${spar.id}`, () => HttpResponse.json(spar)),
  );
  render(<Component />, { initialEntries: [`/transactions?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  const row = await within(screen.getByRole('region', { name: 'Transactions' })).findByRole(
    'link',
    { name: 'Groceries' },
  );

  // act
  await user.click(await within(details).findByRole('link', { name: 'Spar' }));

  // assert
  const locationDetails = await screen.findByRole('dialog', { name: 'Location details' });
  expect(
    await within(locationDetails).findByRole('heading', { level: 2, name: 'Spar' }),
  ).toBeInTheDocument();
  expect(
    within(screen.getByRole('region', { name: 'Transactions' })).getByRole('link', {
      name: 'Groceries',
    }),
  ).toBe(row);
  expect(feedRequestCount).toBe(1);
});

test('chooses the first row with the Down key in the details of a transaction the feed has not loaded', async () => {
  // arrange
  const user = userEvent.setup();
  const olderExpense = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c99',
    transaction_date: '2026-09-20',
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 2,
        page: 1,
        size: 15,
        pages: 2,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${olderExpense.id}`, () =>
      HttpResponse.json(olderExpense),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/transactions?transaction=${olderExpense.id}`],
  });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  await within(details).findByRole('heading', { level: 2, name: 'Groceries' });
  details.focus();

  // act
  await user.keyboard('{ArrowDown}');

  // assert
  await waitFor(() => {
    expect(new URLSearchParams(router.state.location.search).get('transaction')).toBe(expense.id);
  });
});

test('counts each applied group once and Clear keeps the search while resetting every filter', async () => {
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [
      `/transactions?search=food&date_from=2026-10-01&transaction_types=EXPENSE&transaction_types=TRANSFER&account_ids=${wallet.id}&category_ids=${category.id}&category_ids=${cafes.id}&location_ids=6b7c8d9e-0f1a-4b2c-9d3e-4f5a6b7c8d92&base_currency_amount_from=10&order=base_currency_amount:desc`,
    ],
  });
  const summary = await screen.findByRole('button', {
    name: 'Edit filters: From 01.10.2026 · Expense, Transfer · Wallet · Groceries +1 · 1 selected · Over $10 · Largest first',
  });
  expect(screen.getByRole('button', { name: 'Filters' })).toHaveTextContent('7');
  await user.click(summary);
  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'To' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'September' })).toBeDisabled();
  expect(screen.getByText('Months and To jump with Newest first only.')).toBeInTheDocument();
  await user.keyboard('{Escape}');
  expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus();
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  await waitFor(() => {
    expect(router.state.location.search).toBe('?search=food');
  });
  expect(screen.queryByRole('button', { name: /^Edit filters:/ })).not.toBeInTheDocument();
  expect(screen.getByRole('searchbox', { name: 'Search transactions' })).toHaveValue('food');
});

test('searches by category purpose without clearing hidden selections and Back returns to the sections', async () => {
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  const { router } = render(<Component />);
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  await user.click(screen.getByRole('button', { name: /^Categories/ }));
  await user.click(screen.getByRole('checkbox', { name: /^Groceries/ }));
  await user.type(screen.getByRole('searchbox', { name: 'Search categories' }), 'income costs');
  expect(screen.queryByRole('checkbox', { name: /^Groceries/ })).not.toBeInTheDocument();
  await user.click(screen.getByRole('checkbox', { name: /^Cafes/ }));
  await waitFor(() => {
    expect(new URLSearchParams(router.state.location.search).getAll('category_ids')).toEqual([
      category.id,
      cafes.id,
    ]);
  });
  await user.clear(screen.getByRole('searchbox', { name: 'Search categories' }));
  expect(screen.getByRole('checkbox', { name: /^Groceries/ })).toBeChecked();
  expect(screen.getByRole('checkbox', { name: /^Cafes/ })).toBeChecked();
  await user.type(screen.getByRole('searchbox', { name: 'Search categories' }), 'absent');
  expect(screen.getByText('No matches.')).toBeInTheDocument();
  await user.click(
    within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('button', { name: 'Clear' }),
  );
  await user.click(screen.getByRole('button', { name: 'Back to filters' }));
  expect(screen.getByRole('button', { name: /^Categories/ })).toHaveTextContent('Any');
  expect(screen.getByRole('region', { name: 'Sort' })).toBeInTheDocument();
});

test.each(['open', 'closed'])(
  'drops the count while filters load and shows the new one with the panel %s',
  async (panelState) => {
    const user = userEvent.setup();
    let releaseResponse: (() => void) | undefined;
    const responseReady = new Promise<void>((resolve) => {
      releaseResponse = resolve;
    });
    server.use(
      http.get('http://localhost/api/accounting/transactions', async ({ request }) => {
        const isFiltered = new URL(request.url).searchParams.has('transaction_types');
        if (isFiltered) {
          await responseReady;
        }
        return HttpResponse.json({
          items: [],
          total: isFiltered ? 7 : 0,
          page: 1,
          size: 15,
          pages: 1,
        } satisfies components['schemas']['Page_Transaction_']);
      }),
    );
    render(<Component />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    expect(await screen.findByRole('button', { name: 'Show 0 transactions' })).toHaveAttribute(
      'aria-busy',
      'false',
    );
    await user.click(screen.getByRole('checkbox', { name: 'Expense' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Show transactions' })).toHaveAttribute(
        'aria-busy',
        'true',
      );
    });
    expect(screen.queryByRole('button', { name: 'Show 0 transactions' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close filters' }));
    if (panelState === 'closed') {
      expect(screen.getByRole('heading', { level: 1, name: 'Transactions' })).toBeInTheDocument();
      releaseResponse?.();
      expect(
        await screen.findByRole('heading', { level: 1, name: 'Transactions, 7 transactions' }),
      ).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    if (panelState === 'open') {
      expect(screen.getByRole('button', { name: 'Show transactions' })).toHaveAttribute(
        'aria-busy',
        'true',
      );
      releaseResponse?.();
    }
    const showButton = await screen.findByRole('button', { name: 'Show 7 transactions' });
    expect(showButton).toHaveAttribute('aria-busy', 'false');
    await user.click(showButton);
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus();
  },
);

test('clears a typed From date after a pause and keeps the panel open', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedDatesFrom: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedDatesFrom.push(new URL(request.url).searchParams.get('date_from'));
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  const { router } = render(<Component />, {
    initialEntries: ['/transactions?date_from=2026-10-01'],
  });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  await user.click(screen.getByRole('button', { name: 'Clear From' }));
  expect(screen.getByRole('textbox', { name: 'From' })).toHaveValue('');
  expect(screen.queryByRole('button', { name: 'Clear From' })).not.toBeInTheDocument();
  await waitFor(() => {
    expect(router.state.location.search).toBe('');
  });
  // the list asks without the cleared date once the page has rendered the new filters
  await waitFor(() => {
    expect(requestedDatesFrom.at(-1)).toBeNull();
  });
  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Clear To' }));

  // assert
  expect(screen.getByRole('textbox', { name: 'To' })).toHaveValue('');
  expect(screen.queryByRole('button', { name: 'Clear To' })).not.toBeInTheDocument();
});

test('keeps a newly toggled type when a pending amount applies and Reset all cancels pending input', async () => {
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  const { router } = render(<Component />);
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  await user.type(screen.getByLabelText('From, USD'), '100');
  await user.click(screen.getByRole('checkbox', { name: 'Expense' }));
  expect(
    await screen.findByRole('button', { name: 'Edit filters: Expense · Over $100' }),
  ).toBeInTheDocument();
  await user.type(screen.getByRole('textbox', { name: 'From' }), '01102026');
  await user.type(screen.getByLabelText('To, USD'), '500');
  await user.click(screen.getByRole('button', { name: 'Reset all' }));
  await waitFor(() => {
    expect(screen.getByLabelText('From, USD')).toHaveValue('');
  });
  await user.type(screen.getByLabelText('From, USD'), '20');
  expect(await screen.findByRole('button', { name: 'Edit filters: Over $20' })).toBeInTheDocument();
  expect(new URLSearchParams(router.state.location.search).has('base_currency_amount_to')).toBe(
    false,
  );
  expect(new URLSearchParams(router.state.location.search).has('transaction_types')).toBe(false);
});

test.each([
  'Show transactions',
  'Close filters',
  'Escape',
  'outside',
  'Filters',
  'Accounts',
  'Categories',
  'Income sources',
  'Locations',
  'September',
  'swipe',
])('applies pending dates and amounts together before %s', async (action) => {
  const user = userEvent.setup();
  const requestedPeriods: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      requestedPeriods.push(new URL(request.url).searchParams.get('date_to'));
      return HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 15,
        pages: 0,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  const { router } = render(<Component />);
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  await user.type(screen.getByRole('textbox', { name: 'From' }), '01102026');
  await user.type(screen.getByLabelText('From, USD'), '100');
  expect(router.state.location.search).toBe('');
  if (action === 'Escape') {
    await user.keyboard('{Escape}');
  } else if (action === 'swipe') {
    await user.pointer({
      keys: '[TouchA>]',
      target: screen.getByRole('heading', { name: 'Filters' }),
      coords: { clientY: 100 },
    });
    await user.pointer({ pointerName: 'TouchA', coords: { clientY: 500 } });
    await user.pointer({ keys: '[/TouchA]' });
  } else if (action === 'outside') {
    await user.click(screen.getByRole('heading', { level: 1 }));
  } else if (action === 'Show transactions') {
    await user.click(screen.getByRole('button', { name: 'Show 0 transactions' }));
  } else if (['Accounts', 'Categories', 'Income sources', 'Locations'].includes(action)) {
    await user.click(screen.getByRole('button', { name: new RegExp(`^${action}`) }));
  } else {
    await user.click(screen.getByRole('button', { name: action }));
  }
  await waitFor(() => {
    const searchParams = new URLSearchParams(router.state.location.search);
    expect(searchParams.get('date_from')).toBe('2026-10-01');
    expect(searchParams.get('base_currency_amount_from')).toBe('100.00');
  });
  if (['Accounts', 'Categories', 'Income sources', 'Locations'].includes(action)) {
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Back to filters' }));
    expect(screen.getByRole('textbox', { name: 'From' })).toHaveValue('01.10.2026');
    expect(screen.getByLabelText('From, USD')).toHaveValue('100.00');
  } else {
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  }
  if (action === 'September') {
    await waitFor(() => {
      expect(requestedPeriods).toContain('2026-10-01');
    });
  }
});

test.each([
  {
    date: '30022026',
    amount: '100',
    upperAmount: '',
    expectedDate: null,
    expectedAmount: '100.00',
  },
  {
    date: '01102026',
    amount: '100',
    upperAmount: '5',
    expectedDate: '2026-10-01',
    expectedAmount: null,
  },
  { date: '30022026', amount: '100', upperAmount: '5', expectedDate: null, expectedAmount: null },
])(
  'applies only valid pending filter groups on close: $date / $amount–$upperAmount',
  async ({ date, amount, upperAmount, expectedDate, expectedAmount }) => {
    const user = userEvent.setup();
    server.use(
      http.get('http://localhost/api/accounting/transactions', () =>
        HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          size: 15,
          pages: 0,
        } satisfies components['schemas']['Page_Transaction_']),
      ),
    );
    const { router } = render(<Component />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.type(screen.getByRole('textbox', { name: 'From' }), date);
    await user.type(screen.getByLabelText('From, USD'), amount);
    if (upperAmount !== '') {
      await user.type(screen.getByLabelText('To, USD'), upperAmount);
    }
    await user.click(screen.getByRole('button', { name: 'Show 0 transactions' }));
    await waitFor(() => {
      const searchParams = new URLSearchParams(router.state.location.search);
      expect(searchParams.get('date_from')).toBe(expectedDate);
      expect(searchParams.get('base_currency_amount_from')).toBe(expectedAmount);
      expect(searchParams.has('base_currency_amount_to')).toBe(false);
    });
    expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
  },
);

test.each(['Show 0 transactions', 'Accounts'])(
  'keeps a pending To jump before %s',
  async (action) => {
    const user = userEvent.setup();
    const requestedDateTos: (string | null)[] = [];
    server.use(
      http.get('http://localhost/api/accounting/transactions', ({ request }) => {
        requestedDateTos.push(new URL(request.url).searchParams.get('date_to'));
        return HttpResponse.json({
          items: [],
          total: 0,
          page: 1,
          size: 15,
          pages: 0,
        } satisfies components['schemas']['Page_Transaction_']);
      }),
    );
    render(<Component />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
    });
    await user.click(screen.getByRole('button', { name: 'Filters' }));
    await user.clear(screen.getByRole('textbox', { name: 'To' }));
    await user.type(screen.getByRole('textbox', { name: 'To' }), '01032024');
    if (action === 'Accounts') {
      await user.click(screen.getByRole('button', { name: /^Accounts/ }));
    } else {
      await user.click(screen.getByRole('button', { name: action }));
    }
    await waitFor(() => {
      expect(requestedDateTos).toContain('2024-03-01');
    });
    if (action === 'Accounts') {
      await user.click(screen.getByRole('button', { name: 'Back to filters' }));
      expect(screen.getByRole('textbox', { name: 'To' })).toHaveValue('01.03.2024');
    } else {
      expect(screen.queryByRole('dialog', { name: 'Filters' })).not.toBeInTheDocument();
    }
  },
);

test('shows the generic button text only until the first transaction total arrives', async () => {
  const user = userEvent.setup();
  let releaseResponse: (() => void) | undefined;
  const responseReady = new Promise<void>((resolve) => {
    releaseResponse = resolve;
  });
  server.use(
    http.get('http://localhost/api/accounting/transactions', async () => {
      await responseReady;
      return HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 15,
        pages: 0,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Filters' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  expect(screen.getByRole('button', { name: 'Show transactions' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  releaseResponse?.();
  expect(await screen.findByRole('button', { name: 'Show 0 transactions' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
  await user.click(screen.getByRole('button', { name: 'Close filters' }));
  await user.click(screen.getByRole('button', { name: 'Filters' }));
  expect(screen.getByRole('button', { name: 'Show 0 transactions' })).toHaveAttribute(
    'aria-busy',
    'false',
  );
});

test('shows skeleton rows instead of the previous transactions while a filter change loads', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', async ({ request }) => {
      if (new URL(request.url).searchParams.has('transaction_types')) {
        await delay('infinite');
      }
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/transactions'] });
  await waitFor(() => {
    expect(screen.getByRole('region', { name: 'Transactions' })).toHaveTextContent(category.name);
  });

  // act
  await act(() => router.navigate('/transactions?transaction_types=INCOME'));

  // assert
  const feed = screen.getByRole('region', { name: 'Transactions' });
  expect(feed).toHaveAttribute('aria-busy', 'true');
  expect(feed).not.toHaveTextContent(category.name);
  expect(screen.queryByText('Nothing matches these filters')).not.toBeInTheDocument();
});
