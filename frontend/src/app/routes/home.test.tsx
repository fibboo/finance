import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { Component } from './home';

const cashTypeId = '4b6f2a1e-3c5d-4e7f-9a0b-1c2d3e4f5a61';
const cardsTypeId = '4b6f2a1e-3c5d-4e7f-9a0b-1c2d3e4f5a62';

const wallet = {
  name: 'Wallet',
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a03',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '412.50',
  currency: 'USD',
  color: null,
  base_currency_rate: '1',
  status: 'ACTIVE',
  base_currency_balance: '412.50',
  classification_id: cashTypeId,
} satisfies components['schemas']['Account'];

const moneyAccountTypes = [
  { id: cashTypeId, name: 'Cash', kind: 'MONEY_ACCOUNT', is_default: true },
  { id: cardsTypeId, name: 'Cards', kind: 'MONEY_ACCOUNT', is_default: false },
] satisfies components['schemas']['Classification'][];

const cashBalance = {
  account_count: 1,
  total_balance: '412.50',
  estimated_total_balance: null,
  has_unvalued_balance: false,
  estimate_rates: [],
} satisfies components['schemas']['AccountBalanceSummary'];

const accountSummary = {
  total: cashBalance,
  filtered: cashBalance,
  types: [{ ...cashBalance, classification_id: cashTypeId }],
} satisfies components['schemas']['AccountSummary'];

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
  postings: [
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
      amount: '-42.80',
      currency: 'USD',
      base_amount: '-42.80',
      account: wallet,
    },
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
      amount: '42.80',
      currency: 'USD',
      base_amount: '42.80',
      account: {
        ...wallet,
        name: 'Groceries',
        id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
        kind: 'EXPENSE',
        currency: null,
      },
    },
  ],
} satisfies components['schemas']['Transaction'];

const income = {
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c4d',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  transaction_date: '2026-03-02',
  comment: null,
  base_currency_amount: '640.00',
  location: null,
  income_period: '2026-03-01',
  transaction_type: 'INCOME',
  status: 'ACTIVE',
  created_at: '2026-10-14T09:00:00Z',
  updated_at: '2026-10-14T09:00:00Z',
  postings: [
    {
      id: '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b61',
      amount: '-640.00',
      currency: 'USD',
      base_amount: '-640.00',
      account: {
        name: 'Design project',
        id: '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f',
        user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
        kind: 'INCOME',
        balance: '0',
        currency: null,
        color: null,
        base_currency_rate: '0',
        status: 'ACTIVE',
        base_currency_balance: '0.00',
      },
    },
    {
      id: '9d8c7b6a-5f4e-4d3c-8b2a-1f0e9d8c7b62',
      amount: '640.00',
      currency: 'USD',
      base_amount: '640.00',
      account: {
        name: 'Freelance',
        id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a01',
        user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
        kind: 'ASSET',
        balance: '1940.00',
        currency: 'USD',
        color: '#A15CB8',
        base_currency_rate: '1',
        status: 'ACTIVE',
        base_currency_balance: '1940.00',
      },
    },
  ],
} satisfies components['schemas']['Transaction'];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 12));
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
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(accountSummary),
    ),
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(moneyAccountTypes),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) =>
      new URL(request.url).searchParams.get('order') === 'recent_use'
        ? HttpResponse.json({
            items: [wallet],
            total: 1,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Account_'])
        : HttpResponse.json(null, { status: 400 }),
    ),
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        has_unvalued_income_costs: false,
        has_unvalued_personal_spending: false,
        month: '2026-10-01',
        total_balance: '412.50',
        estimated_total_balance: null,
        earned: '0.00',
        spent: '42.80',
        left_over: '-42.80',
        unvalued_spent: [],
        estimated_unvalued_spent: null,
        estimate_rates: [],
        spending_by_type: [],
      } satisfies components['schemas']['Summary']),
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
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, () =>
      HttpResponse.json(expense),
    ),
    // the details of the top transaction and of its first money account, which show by default
    http.get('http://localhost/api/accounting/transactions/:transactionId', ({ params }) =>
      HttpResponse.json({
        ...expense,
        id: String(params['transactionId']),
      } satisfies components['schemas']['Transaction']),
    ),
    http.get('http://localhost/api/accounting/accounts/:accountId', ({ params }) =>
      HttpResponse.json({
        ...wallet,
        id: String(params['accountId']),
      } satisfies components['schemas']['Account']),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  document.documentElement.removeAttribute('style');
});

test('shows the amounts once a failed accounting dictionary loads on retry', async () => {
  // arrange
  const user = userEvent.setup();
  let isDictionaryFailed = true;
  server.use(
    http.get('http://localhost/api/dictionaries/accounting', () =>
      isDictionaryFailed
        ? HttpResponse.json(null, { status: 500 })
        : HttpResponse.json({
            currencies: [
              { key: 'EUR', label: 'Euro', minor_units: 2 },
              { key: 'USD', label: 'US Dollar', minor_units: 2 },
            ],
            transaction_types: [{ key: 'EXPENSE', label: 'Expense' }],
            transaction_orders: [],
          } satisfies components['schemas']['AccountingDictionaries']),
    ),
  );
  render(<Component />);
  // every amount waits for the minor units of its currency, which the dictionary gives
  const recent = await screen.findByRole('region', { name: 'Recent transactions' });
  expect(await within(recent).findByText("Couldn't load the currencies")).toBeInTheDocument();
  // the type strip, the month and the recent transactions
  expect(screen.getAllByText("Couldn't load the currencies").length).toBeGreaterThanOrEqual(3);
  expect(screen.queryByRole('region', { name: 'Accounts by type' })).not.toBeInTheDocument();
  const typeDetails = screen.getByRole('dialog', { name: 'Account type details' });
  expect(await within(typeDetails).findByText("Couldn't load the currencies")).toBeInTheDocument();
  isDictionaryFailed = false;

  // act
  await user.click(within(recent).getByRole('button', { name: 'Try again' }));

  // assert
  const types = await screen.findByRole('region', { name: 'Accounts by type' });
  expect(await within(types).findByRole('link', { name: /^Cash/ })).toBeInTheDocument();
  await waitFor(() => {
    expect(screen.queryByText("Couldn't load the currencies")).not.toBeInTheDocument();
  });
});

test('shows the type of the top transaction beside it while none is chosen', async () => {
  // act
  render(<Component />);

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(details).not.toHaveFocus();
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(
    await within(typeDetails).findByRole('heading', { level: 2, name: 'Cash' }),
  ).toBeInTheDocument();
  expect(typeDetails).not.toHaveFocus();
  expect(within(typeDetails).getByText('$412.50')).toBeInTheDocument();
  expect(within(typeDetails).getByRole('button', { name: 'Show 1 account' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  const types = screen.getByRole('region', { name: 'Accounts by type' });
  expect(within(types).getByText('Balances in USD')).toBeInTheDocument();
  const typeLink = within(types).getByRole('link', { name: /^Cash/ });
  expect(typeLink).not.toHaveAttribute('aria-current');
  expect(typeLink).toHaveTextContent('Cash11 account$412.50100% of assets');
});

test('shows the framed transaction skeleton before Recent answers and keeps it until the details do', async () => {
  // arrange
  let answerFeed = (): void => undefined;
  const feedAnswered = new Promise<void>((resolve) => {
    answerFeed = resolve;
  });
  let answerDetails = (): void => undefined;
  const detailsAnswered = new Promise<void>((resolve) => {
    answerDetails = resolve;
  });
  server.use(
    http.get('http://localhost/api/accounting/transactions', async () => {
      await feedAnswered;
      return HttpResponse.json({
        items: [expense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get(`http://localhost/api/accounting/transactions/${expense.id}`, async () => {
      await detailsAnswered;
      return HttpResponse.json(expense);
    }),
  );

  // act
  render(<Component />);

  // assert
  // the labels of an expense stand in a busy card while the feed loads
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(details).toHaveAttribute('aria-busy', 'true');
  expect(within(details).getByText('From')).toBeInTheDocument();
  expect(within(details).getByText('Comment')).toBeInTheDocument();

  // act
  answerFeed();

  // assert
  const recentTransactions = await screen.findByRole('region', { name: 'Recent transactions' });
  expect(
    await within(recentTransactions).findByRole('link', { name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(details).toHaveAttribute('aria-busy', 'true');
  expect(within(details).queryByRole('heading', { level: 2 })).not.toBeInTheDocument();

  // act
  answerDetails();

  // assert
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(details).toHaveAttribute('aria-busy', 'false');
});

test('opens the details of a recent transaction on Home', async () => {
  // arrange
  const user = userEvent.setup();
  render(<Component />);
  const recentTransactions = await screen.findByRole('region', { name: 'Recent transactions' });

  // act
  await user.click(await within(recentTransactions).findByRole('link', { name: 'Groceries' }));

  // assert
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('heading', { level: 1, name: 'Home' })).toBeInTheDocument();
  expect(within(recentTransactions).getByRole('link', { name: 'Groceries' })).toHaveAttribute(
    'aria-current',
    'true',
  );
});

test('opens a type from its card and one of its accounts in place with a way back', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );
  render(<Component />);
  const types = await screen.findByRole('region', { name: 'Accounts by type' });

  // act
  await user.click(await within(types).findByRole('link', { name: /^Cash/ }));

  // assert
  expect(within(types).getByRole('link', { name: /^Cash/ })).toHaveAttribute(
    'aria-current',
    'true',
  );
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });

  // act
  await user.click(within(typeDetails).getByRole('button', { name: 'Show 1 account' }));

  // assert
  const accounts = await within(typeDetails).findByRole('list', { name: 'Accounts in Cash' });
  const accountLink = await within(accounts).findByRole('link', { name: 'Wallet' });
  expect(accountLink).toHaveAttribute(
    'href',
    `/?account_type=${cashTypeId}&type_account=${wallet.id}`,
  );
  // the row leaves out the type the panel already names
  expect(within(accounts).queryByText('Cash')).not.toBeInTheDocument();

  // act
  await user.click(accountLink);

  // assert
  const accountDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(accountDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account type details' })).not.toBeInTheDocument();
  expect(within(accountDetails).getByRole('link', { name: 'Adjust balance' })).toHaveAttribute(
    'href',
    `/?account_type=${cashTypeId}&type_account=${wallet.id}&new_transaction=ADJUSTMENT&new_transaction_account=${wallet.id}`,
  );
  expect(within(accountDetails).getByRole('link', { name: 'Transactions' })).toHaveAttribute(
    'href',
    `/transactions?account_ids=${wallet.id}`,
  );
  expect(within(accountDetails).getByRole('button', { name: 'Delete account' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  // act
  await user.click(within(accountDetails).getByRole('link', { name: 'Cash' }));

  // assert
  // the disclosure stays open on the way back
  const shownTypeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(within(shownTypeDetails).getByRole('button', { name: 'Hide accounts' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(await within(shownTypeDetails).findByRole('link', { name: 'Wallet' })).toBeVisible();
});

test('starts every type collapsed and follows the type of a chosen transaction', async () => {
  // arrange
  const user = userEvent.setup();
  const card = {
    ...wallet,
    name: 'Visa',
    id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a07',
    classification_id: cardsTypeId,
  } satisfies components['schemas']['Account'];
  const cardExpense = {
    ...expense,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c47',
    postings: expense.postings.map((posting) => ({
      ...posting,
      account: posting.account.kind === 'ASSET' ? card : { ...posting.account, name: 'Fuel' },
    })),
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        ...accountSummary,
        types: [
          { ...cashBalance, classification_id: cardsTypeId },
          { ...cashBalance, classification_id: cashTypeId },
        ],
      } satisfies components['schemas']['AccountSummary']),
    ),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [cardExpense, expense],
        total: 2,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
    http.get(`http://localhost/api/accounting/transactions/${cardExpense.id}`, () =>
      HttpResponse.json(cardExpense),
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/?account_type=${cashTypeId}&type_account=${wallet.id}`],
  });
  await user.click(await screen.findByRole('link', { name: 'Cash' }));
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  await user.click(await within(typeDetails).findByRole('button', { name: 'Show 1 account' }));
  const types = screen.getByRole('region', { name: 'Accounts by type' });

  // act
  await user.click(within(types).getByRole('link', { name: /^Cards/ }));

  // assert
  const cardsDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(
    await within(cardsDetails).findByRole('heading', { level: 2, name: 'Cards' }),
  ).toBeInTheDocument();
  expect(within(cardsDetails).getByRole('button', { name: 'Show 1 account' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  // act
  const recent = screen.getByRole('region', { name: 'Recent transactions' });
  await user.click(within(recent).getByRole('link', { name: 'Groceries' }));

  // assert
  // the transaction comes after the type, so the transaction's type shows and none stays chosen
  const followedDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(
    await within(followedDetails).findByRole('heading', { level: 2, name: 'Cash' }),
  ).toBeInTheDocument();
  expect(within(types).getByRole('link', { name: /^Cards/ })).not.toHaveAttribute('aria-current');
  expect(within(types).getByRole('link', { name: /^Cash/ })).not.toHaveAttribute('aria-current');
  // choosing the transaction drops the chosen type, so closing it leaves no type account behind
  expect(router.state.location.search).toBe(`?transaction=${expense.id}`);
});

test('opens the account of an old Home link inside its type', async () => {
  // arrange
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );

  // act
  const { router } = render(<Component />, { initialEntries: [`/?account=${wallet.id}`] });

  // assert
  const accountDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(accountDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(within(accountDetails).getByRole('link', { name: 'Cash' })).toBeInTheDocument();
  expect(router.state.location.search).toBe(
    `?account_type=${cashTypeId}&type_account=${wallet.id}`,
  );
});

test('shows the accounts of a type at once on a phone and hides them on request', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 390);
  render(<Component />, { initialEntries: [`/?account_type=${cashTypeId}`] });
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });

  // assert
  const accounts = await within(typeDetails).findByRole('list', { name: 'Accounts in Cash' });
  expect(await within(accounts).findByRole('link', { name: 'Wallet' })).toBeInTheDocument();

  // act
  await user.click(within(typeDetails).getByRole('button', { name: 'Hide accounts' }));

  // assert
  expect(within(typeDetails).getByRole('button', { name: 'Show 1 account' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('lists the accounts of a type at once beside the transaction on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  render(<Component />);
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });

  // assert
  const accounts = await within(typeDetails).findByRole('list', { name: 'Accounts in Cash' });
  expect(await within(accounts).findByRole('link', { name: 'Wallet' })).toBeVisible();
  const details = screen.getByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Groceries' }),
  ).toBeInTheDocument();
  // the transaction comes first and the type after it
  expect(screen.getAllByRole('dialog')).toEqual([details, typeDetails]);

  // act
  await user.click(within(typeDetails).getByRole('button', { name: 'Hide accounts' }));

  // assert
  expect(within(typeDetails).getByRole('button', { name: 'Show 1 account' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
});

test('opens an account of the type in its place beside the transaction on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );
  const { router } = render(<Component />, { initialEntries: [`/?account_type=${cashTypeId}`] });
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  const accounts = await within(typeDetails).findByRole('list', { name: 'Accounts in Cash' });

  // act
  await user.click(await within(accounts).findByRole('link', { name: 'Wallet' }));

  // assert
  const accountDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(accountDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account type details' })).not.toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toBeInTheDocument();
  expect(router.state.location.search).toBe(
    `?account_type=${cashTypeId}&type_account=${wallet.id}`,
  );

  // act
  await user.click(within(accountDetails).getByRole('link', { name: 'Cash' }));

  // assert
  const shownTypeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(await within(shownTypeDetails).findByRole('link', { name: 'Wallet' })).toBeVisible();
});

test('lists every account of a type past the first page', async () => {
  // arrange
  const user = userEvent.setup();
  const accounts = Array.from({ length: 101 }, (_, index) => ({
    ...wallet,
    name: `Account ${String(index + 1)}`,
    id: `7f0c2f4e-8c1a-4b9e-9d1f-${String(index).padStart(12, '0')}`,
  })) satisfies components['schemas']['Account'][];
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        ...accountSummary,
        types: [{ ...cashBalance, account_count: 101, classification_id: cashTypeId }],
      } satisfies components['schemas']['AccountSummary']),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      const page = Number(searchParams.get('page'));
      return searchParams.get('classification_ids') === cashTypeId
        ? HttpResponse.json({
            items: page === 1 ? accounts.slice(0, 100) : accounts.slice(100),
            total: 101,
            page,
            size: 100,
            pages: 2,
          } satisfies components['schemas']['Page_Account_'])
        : HttpResponse.json(null, { status: 400 });
    }),
  );
  render(<Component />, { initialEntries: [`/?account_type=${cashTypeId}`] });
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });

  // act
  await user.click(await within(typeDetails).findByRole('button', { name: 'Show 101 accounts' }));

  // assert
  const list = await within(typeDetails).findByRole('list', { name: 'Accounts in Cash' });
  expect(await within(list).findByRole('link', { name: 'Account 101' })).toBeInTheDocument();
  expect(within(list).getAllByRole('listitem')).toHaveLength(101);
});

test('shows a partial balance when a type has no complete estimate', async () => {
  // arrange
  const partialBalance = {
    ...cashBalance,
    total_balance: '100.00',
    has_unvalued_balance: true,
  } satisfies components['schemas']['AccountBalanceSummary'];
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        total: partialBalance,
        filtered: partialBalance,
        types: [{ ...partialBalance, classification_id: cashTypeId }],
      } satisfies components['schemas']['AccountSummary']),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account_type=${cashTypeId}`] });

  // assert
  const types = await screen.findByRole('region', { name: 'Accounts by type' });
  expect(await within(types).findByRole('link', { name: /^Cash/ })).toHaveTextContent(
    'Cash11 account$100.00 Partial100% of assets',
  );
  const typeDetails = await screen.findByRole('dialog', { name: 'Account type details' });
  expect(
    await within(typeDetails).findByText(
      'Estimate unavailable: some balances have no rate yet and are left out of this total.',
    ),
  ).toBeInTheDocument();
  expect(within(typeDetails).queryByText(/≈/)).not.toBeInTheDocument();
});

test('shows the share of the assets each type holds or owes', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        ...accountSummary,
        types: [
          { ...cashBalance, total_balance: '300.00', classification_id: cashTypeId },
          {
            ...cashBalance,
            total_balance: '-100.00',
            estimated_total_balance: '-1.00',
            classification_id: cardsTypeId,
          },
        ],
      } satisfies components['schemas']['AccountSummary']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const types = await screen.findByRole('region', { name: 'Accounts by type' });
  // the share is of the types with a positive balance, and the estimate counts where there is one
  expect(await within(types).findByRole('link', { name: /^Cash/ })).toHaveTextContent(
    '100% of assets',
  );
  expect(within(types).getByRole('link', { name: /^Cards/ })).toHaveTextContent(
    '<1% of assets owed',
  );
  expect(within(types).getByRole('link', { name: 'All' })).toHaveAttribute('href', '/accounts');
});

test('shows the type strip once a failed summary loads on retry and keeps the feed meanwhile', async () => {
  // arrange
  const user = userEvent.setup();
  let isSummaryFailed = true;
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      isSummaryFailed
        ? HttpResponse.json(null, { status: 500 })
        : HttpResponse.json(accountSummary),
    ),
  );
  render(<Component />);
  const recent = await screen.findByRole('region', { name: 'Recent transactions' });
  expect(await within(recent).findByRole('link', { name: /^Groceries/ })).toBeInTheDocument();
  const typesError = await screen.findByText('Account types could not be loaded.');
  isSummaryFailed = false;

  // act
  await user.click(within(typesError).getByRole('button', { name: 'Try again' }));

  // assert
  const types = await screen.findByRole('region', { name: 'Accounts by type' });
  expect(await within(types).findByRole('link', { name: /^Cash/ })).toBeInTheDocument();
});

test('opens the account of a posting on Home in place of the transaction under the type', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );
  render(<Component />, { initialEntries: [`/?transaction=${expense.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Transaction details' });
  const accountLink = await within(details).findByRole('link', { name: 'Wallet' });

  // act
  await user.click(accountLink);

  // assert
  expect(accountLink).toHaveAttribute(
    'href',
    `/?transaction=${expense.id}&entry=account.${wallet.id}`,
  );
  expect(await screen.findByRole('link', { name: 'Transaction' })).toBeInTheDocument();
  // the type of the transaction stays above the account opened from the card
  expect(screen.getByRole('dialog', { name: 'Account type details' })).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: 'Account details' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Transaction details' })).not.toBeInTheDocument();
});

test.each([
  { region: 'Accounts by type', link: /^Cash/, panel: 'Account type details', heading: 'Cash' },
  {
    region: 'Recent transactions',
    link: /^Groceries/,
    panel: 'Transaction details',
    heading: 'Groceries',
  },
])(
  'dismisses and reopens $panel on Home after a swipe',
  async ({ region, link, panel, heading }) => {
    // arrange
    const user = userEvent.setup();
    render(<Component />);
    const section = await screen.findByRole('region', { name: region });
    const entryLink = await within(section).findByRole('link', { name: link });

    for (const second of [0, 1]) {
      // act
      await user.click(entryLink);

      // assert
      const details = await screen.findByRole('dialog', { name: panel });
      const title = await within(details).findByRole('heading', { name: heading });
      expect(title).toBeVisible();
      expect(details).toHaveFocus();
      expect(entryLink).toHaveAttribute('aria-current', 'true');
      expect(screen.getByTestId('details-panel-backdrop')).toBeInTheDocument();

      // user-event emits a compatibility click after a touch drag; browsers suppress it.
      title.addEventListener(
        'pointerdown',
        (event) => {
          event.preventDefault();
        },
        { once: true },
      );

      // act
      vi.setSystemTime(new Date(2026, 9, 20, 12, 0, second));
      await user.pointer({
        keys: '[TouchA>]',
        target: title,
        coords: { clientY: 100 },
      });
      vi.setSystemTime(new Date(2026, 9, 20, 12, 0, second, 100));
      await user.pointer({ pointerName: 'TouchA', coords: { clientY: 200 } });
      await user.pointer({ keys: '[/TouchA]' });

      // assert
      await waitFor(() => {
        expect(screen.queryByTestId('details-panel-backdrop')).not.toBeInTheDocument();
      });
      expect(entryLink).not.toHaveAttribute('aria-current');
      expect(entryLink).toHaveFocus();
    }
  },
);

test.each([
  {
    case: 'a type while a transaction is open',
    initialEntry: `/?transaction=${expense.id}`,
    region: 'Accounts by type',
    link: /^Cash/,
    opened: 'Account type details',
    kept: 'Transaction details',
  },
  {
    case: 'a transaction while a type is open',
    initialEntry: `/?account_type=${cashTypeId}`,
    region: 'Recent transactions',
    link: /^Groceries/,
    opened: 'Transaction details',
    kept: 'Account type details',
  },
])('opens $case and keeps both', async ({ initialEntry, region, link, opened, kept }) => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(wallet),
    ),
  );
  render(<Component />, { initialEntries: [initialEntry] });
  await screen.findByRole('dialog', { name: kept });
  const section = await screen.findByRole('region', { name: region });

  // act
  await user.click(await within(section).findByRole('link', { name: link }));

  // assert
  expect(await screen.findByRole('dialog', { name: opened })).toBeInTheDocument();
  expect(screen.getByRole('dialog', { name: kept })).toBeInTheDocument();
});

test('shows the latest transactions of the whole history up to the local today', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      return searchParams.get('size') === '15' &&
        !searchParams.has('date_from') &&
        searchParams.get('date_to') === '2026-10-20'
        ? HttpResponse.json({
            items: [income],
            total: 1,
            page: 1,
            size: 15,
            pages: 1,
          } satisfies components['schemas']['Page_Transaction_'])
        : HttpResponse.json(null, { status: 400 });
    }),
  );

  // act
  render(<Component />);

  // assert
  const recent = await screen.findByRole('region', { name: 'Recent transactions' });
  const row = await within(recent).findByRole('listitem');
  expect(row).toHaveTextContent('Design project');
  expect(row).toHaveTextContent('+$640.00');
  expect(screen.getByRole('heading', { name: 'Mon, 02.03.2026' })).toBeInTheDocument();
  expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
});

test('loads the next page when the end of Recent comes into view', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', ({ request }) =>
      new URL(request.url).searchParams.get('page') === '1'
        ? HttpResponse.json({
            items: [income],
            total: 2,
            page: 1,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_'])
        : HttpResponse.json({
            items: [
              {
                ...income,
                id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c4e',
                transaction_date: '2026-03-01',
                postings: income.postings.map((posting) => ({
                  ...posting,
                  account:
                    posting.account.kind === 'INCOME'
                      ? { ...posting.account, name: 'Consulting' }
                      : posting.account,
                })),
              },
            ],
            total: 2,
            page: 2,
            size: 15,
            pages: 2,
          } satisfies components['schemas']['Page_Transaction_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const recent = await screen.findByRole('region', { name: 'Recent transactions' });
  expect(await within(recent).findByText('Consulting')).toBeInTheDocument();
  expect(within(recent).getByText('Design project')).toBeInTheDocument();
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
  expect(screen.getByText('Your income and expenses will show up here.')).toBeInTheDocument();
  const recent = screen.getByRole('region', { name: 'Recent transactions' });
  expect(within(recent).queryByRole('list')).not.toBeInTheDocument();
});

test('hides Recent when its transactions fail to load', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json(null, { status: 500 }),
    ),
  );

  // act
  render(<Component />);

  // assert
  await vi.waitFor(() => {
    expect(screen.queryByRole('region', { name: 'Recent transactions' })).not.toBeInTheDocument();
  });
  expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
});

test('shows a busy recent panel while the transactions load', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/transactions', async () => {
      await delay('infinite');
    }),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByRole('region', { name: 'Recent transactions' })).toHaveAttribute(
    'aria-busy',
    'true',
  );
  expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
});

test('shows a transaction added elsewhere once the tab is shown again at the top of the list', async () => {
  // arrange
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let isAdded = false;
  const addedIncome = {
    ...income,
    id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c4f',
    postings: income.postings.map((posting) => ({
      ...posting,
      account:
        posting.account.kind === 'INCOME'
          ? { ...posting.account, name: 'Consulting' }
          : posting.account,
    })),
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: isAdded ? [addedIncome, income] : [income],
        total: isAdded ? 2 : 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  expect(await screen.findByText('Design project')).toBeInTheDocument();
  isAdded = true;

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  expect(await screen.findByText('Consulting')).toBeInTheDocument();
});

test('replaces the estimates with the valued amounts once refreshed data values them', async () => {
  // arrange
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let isValued = false;
  const card = {
    ...wallet,
    name: 'Credit EUR',
    id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a09',
    kind: 'ASSET',
    balance: '-300.00',
    currency: 'EUR',
    base_currency_rate: '0',
    base_currency_balance: '0.00',
  } satisfies components['schemas']['Account'];
  const unvaluedExpense = {
    ...expense,
    base_currency_amount: null,
    estimated_base_currency_amount: '324.00',
    postings: expense.postings.map((posting) => ({
      ...posting,
      amount: posting.amount.startsWith('-') ? '-300.00' : '300.00',
      currency: 'EUR',
      base_amount: null,
      estimated_base_amount: posting.amount.startsWith('-') ? '-324.00' : '324.00',
      account: posting.account.kind === 'ASSET' ? card : posting.account,
    })),
  } satisfies components['schemas']['Transaction'];
  const valuedExpense = {
    ...unvaluedExpense,
    base_currency_amount: '318.00',
    estimated_base_currency_amount: null,
    postings: unvaluedExpense.postings.map((posting) => ({
      ...posting,
      base_amount: posting.amount.startsWith('-') ? '-318.00' : '318.00',
      estimated_base_amount: null,
    })),
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () => {
      const cardBalance = {
        account_count: 1,
        total_balance: isValued ? '-318.00' : '0.00',
        estimated_total_balance: isValued ? null : '-324.00',
        has_unvalued_balance: !isValued,
        estimate_rates: [],
      } satisfies components['schemas']['AccountBalanceSummary'];
      return HttpResponse.json({
        total: cardBalance,
        filtered: cardBalance,
        types: [{ ...cardBalance, classification_id: cashTypeId }],
      } satisfies components['schemas']['AccountSummary']);
    }),
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        month: '2026-10-01',
        total_balance: isValued ? '-318.00' : '0.00',
        estimated_total_balance: isValued ? null : '-324.00',
        earned: '0.00',
        spent: isValued ? '318.00' : '0.00',
        left_over: isValued ? '-318.00' : '0.00',
        unvalued_spent: isValued ? [] : [{ currency: 'EUR', amount: '300.00' }],
        estimated_unvalued_spent: isValued ? null : '324.00',
        has_unvalued_personal_spending: !isValued,
        has_unvalued_income_costs: false,
        estimated_personal_spending: isValued ? null : '324.00',
        estimated_income_costs: null,
        estimate_rates: [],
        spending_by_type: [],
      } satisfies components['schemas']['Summary']),
    ),
    http.get('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json({
        items: [isValued ? valuedExpense : unvaluedExpense],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']),
    ),
  );
  render(<Component />);
  const accounts = await screen.findByRole('region', { name: 'Accounts by type' });
  const month = screen.getByRole('region', { name: 'This month' });
  const recent = screen.getByRole('region', { name: 'Recent transactions' });
  // The type, the monthly figures and the row each show an estimate
  expect(await within(recent).findByText('≈ -$324.00')).toBeInTheDocument();
  expect(await within(accounts).findByText('≈ -$324.00')).toBeInTheDocument();
  expect(within(month).getAllByText('≈ -$324.00')).toHaveLength(3);
  isValued = true;

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  // the row and its day total
  expect(await within(recent).findAllByText('-$318.00')).toHaveLength(2);
  await waitFor(() => {
    expect(within(accounts).queryByText(/≈/)).not.toBeInTheDocument();
  });
  expect(within(accounts).getByText('-$318.00')).toBeInTheDocument();
  expect(within(month).queryByText('Unvalued spending')).not.toBeInTheDocument();
  for (const region of [accounts, month, recent]) {
    expect(within(region).queryByText(/≈/)).not.toBeInTheDocument();
  }
});

test('shows skeleton rows instead of the previous transactions while the next day loads', async () => {
  // arrange
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  server.use(
    http.get('http://localhost/api/accounting/transactions', async ({ request }) => {
      if (new URL(request.url).searchParams.get('date_to') !== '2026-10-20') {
        await delay('infinite');
      }
      return HttpResponse.json({
        items: [income],
        total: 1,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
  );
  render(<Component />);
  const recent = await screen.findByRole('region', { name: 'Recent transactions' });
  expect(await within(recent).findByText('Design project')).toBeInTheDocument();
  vi.setSystemTime(new Date(2026, 9, 21, 0, 1));

  // act: the user comes back to the tab after midnight
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('region', { name: 'Recent transactions' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
  });
  expect(screen.getByRole('region', { name: 'Recent transactions' })).not.toHaveTextContent(
    'Design project',
  );
  expect(screen.queryByText('Nothing here yet')).not.toBeInTheDocument();
});
