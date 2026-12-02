import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { defaultMoneyTypeId, server } from '@/test/setup';

import { Component } from './accounts';

const wallet = {
  name: 'Wallet',
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a03',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '412.50',
  currency: 'USD',
  color: '#4D8FBF',
  base_currency_rate: '1',
  status: 'ACTIVE',
  base_currency_balance: '412.50',
  classification_id: defaultMoneyTypeId,
} satisfies components['schemas']['Account'];

const creditCard = {
  ...wallet,
  name: 'Credit card',
  id: '8c1a7f0c-2f4e-4b9e-9d1f-0e6a3c2b1a04',
  kind: 'ASSET',
  balance: '-318.40',
  color: '#C2613F',
  base_currency_balance: '-318.40',
} satisfies components['schemas']['Account'];

const travelCard = {
  ...wallet,
  name: 'Travel card',
  id: '2f4e8c1a-7f0c-4b9e-9d1f-0e6a3c2b1a05',
  balance: '0',
  color: '#5B6CD9',
  base_currency_balance: '0',
} satisfies components['schemas']['Account'];

const spendingTypeId = '20000000-0000-4000-8000-000000000001';

const balanceSummary = {
  account_count: 2,
  total_balance: '94.10',
  estimated_total_balance: null,
  has_unvalued_balance: false,
  estimate_rates: [],
} satisfies components['schemas']['AccountBalanceSummary'];

beforeEach(() => {
  server.use(
    // the type of the main card next to the default one
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json([
        { id: defaultMoneyTypeId, name: 'Standard', kind: 'MONEY_ACCOUNT', is_default: true },
        { id: spendingTypeId, name: 'Spending', kind: 'MONEY_ACCOUNT', is_default: false },
      ] satisfies components['schemas']['Classification'][]),
    ),
    // the totals and the balance of each type, listed before the account details it would match
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        total: balanceSummary,
        filtered: balanceSummary,
        types: [{ ...balanceSummary, classification_id: defaultMoneyTypeId }],
      } satisfies components['schemas']['AccountSummary']),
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
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
        transaction_types: [],
        transaction_orders: [],
      } satisfies components['schemas']['AccountingDictionaries']),
    ),
    http.get('http://localhost/api/accounting/currencies', () =>
      HttpResponse.json([
        { key: 'USD', label: 'US Dollar', minor_units: 2 },
      ] satisfies components['schemas']['CurrencyItem'][]),
    ),
    // the details of the top account, which show while no account is chosen
    http.get('http://localhost/api/accounting/accounts/:accountId', ({ params }) => {
      const account = [wallet, creditCard, travelCard].find(
        (item) => item.id === params['accountId'],
      );
      return account === undefined
        ? HttpResponse.json(
            { error_code: 'NOT_FOUND', message: 'Account not found' },
            { status: 404 },
          )
        : HttpResponse.json(account);
    }),
  );
});

test('shows the number of money accounts next to the title and lists both stored kinds together', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) =>
      new URL(request.url).searchParams.getAll('kinds').join() === 'ASSET' &&
      new URL(request.url).searchParams.get('order') === 'recent_use'
        ? HttpResponse.json({
            items: [wallet, creditCard],
            total: 2,
            page: 1,
            size: 100,
            pages: 1,
          } satisfies components['schemas']['Page_Account_'])
        : HttpResponse.json(null, { status: 400 }),
    ),
  );

  // act
  render(<Component />);

  // assert
  expect(
    await screen.findByRole('heading', { level: 1, name: 'Accounts, 2 accounts' }),
  ).toBeInTheDocument();
  expect(await screen.findByRole('region', { name: 'Account balances' })).toHaveTextContent(
    'Wallet',
  );
  expect(screen.getByRole('region', { name: 'Account balances' })).toHaveTextContent('Credit card');
});

test('creates an account from New account and lists it', async () => {
  // arrange
  const user = userEvent.setup();
  let accounts: components['schemas']['Account'][] = [wallet];
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: accounts,
        total: accounts.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.post('http://localhost/api/accounting/accounts', () => {
      accounts = [wallet, travelCard];
      return HttpResponse.json(travelCard);
    }),
  );
  render(<Component />);
  await screen.findByRole('region', { name: 'Account balances' });
  await user.click(await screen.findByRole('button', { name: 'New account' }));
  const form = await screen.findByRole('form', { name: 'New account' });
  await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Travel card');
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Create account' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Create account' }));

  // assert
  expect(await screen.findByText('Travel card')).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'New account' })).not.toBeInTheDocument();
});

test('lists the currencies of New account in the order of their recent use', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get('http://localhost/api/accounting/currencies', () =>
      HttpResponse.json([
        { key: 'EUR', label: 'Euro', minor_units: 2 },
        { key: 'USD', label: 'US Dollar', minor_units: 2 },
      ] satisfies components['schemas']['CurrencyItem'][]),
    ),
  );
  const user = userEvent.setup();
  render(<Component />);
  const newAccountButton = await screen.findByRole('button', { name: 'New account' });
  await waitFor(() => {
    expect(newAccountButton).toBeEnabled();
  });

  // act
  await user.click(newAccountButton);

  // assert
  const form = await screen.findByRole('form', { name: 'New account' });
  expect(
    within(within(form).getByRole('combobox', { name: 'Currency' }))
      .getAllByRole('option')
      .map((option) => option.textContent),
  ).toEqual(['EUR · Euro', 'USD · US Dollar']);
});

test('creates an account when the accounting dictionary fails', async () => {
  // arrange
  const user = userEvent.setup();
  let accounts: components['schemas']['Account'][] = [wallet];
  let created: unknown;
  server.use(
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(null, { status: 500 }),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: accounts,
        total: accounts.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.post('http://localhost/api/accounting/accounts', async ({ request }) => {
      created = await request.json();
      accounts = [wallet, travelCard];
      return HttpResponse.json(travelCard);
    }),
  );
  render(<Component />);
  expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  // the balances wait for the minor units of their currencies, which the dictionary gives
  const balances = await screen.findByRole('region', { name: 'Account balances' });
  expect(within(balances).getByText("Couldn't load the currencies")).toBeInTheDocument();
  expect(within(balances).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  const newAccount = await screen.findByRole('button', { name: 'New account' });
  await waitFor(() => {
    expect(newAccount).toBeEnabled();
  });
  await user.click(newAccount);
  const form = await screen.findByRole('form', { name: 'New account' });
  expect(within(form).getByRole('combobox', { name: 'Currency' })).toHaveValue('USD');
  await user.type(within(form).getByRole('textbox', { name: 'Name' }), 'Travel card');
  const create = within(form).getByRole('button', { name: 'Create account' });
  await waitFor(() => {
    expect(create).toBeEnabled();
  });

  // act
  await user.click(create);

  // assert
  await waitFor(() => {
    expect(created).toMatchObject({
      name: 'Travel card',
      currency: 'USD',
      classification_id: defaultMoneyTypeId,
    });
  });
  expect(screen.queryByRole('form', { name: 'New account' })).not.toBeInTheDocument();
});

test('narrows the list to the accounts matching a term of at least 3 characters', async () => {
  // arrange
  const user = userEvent.setup();
  const searchTerms: (string | null)[] = [];
  const orders: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const searchTerm = new URL(request.url).searchParams.get('search_term');
      searchTerms.push(searchTerm);
      orders.push(new URL(request.url).searchParams.get('order'));
      const items = searchTerm === 'cre' ? [creditCard] : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  render(<Component />);
  await screen.findByRole('region', { name: 'Account balances' });
  await user.type(screen.getByRole('searchbox', { name: 'Search accounts' }), 'cr');

  // act
  await user.type(screen.getByRole('searchbox', { name: 'Search accounts' }), 'e');

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: 'Wallet' })).not.toBeInTheDocument();
  });
  expect(screen.getByRole('region', { name: 'Account balances' })).toHaveTextContent('Credit card');
  expect(
    screen.getByRole('heading', { level: 1, name: 'Accounts, 2 accounts' }),
  ).toBeInTheDocument();
  // the active accounts, every page of them for the groups, then the search
  expect(searchTerms).toEqual([null, null, 'cre']);
  expect(orders).toEqual(['recent_use', 'recent_use', 'recent_use']);
});

test('reads the term from the URL and clears it into a focused field when nothing matches', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items =
        new URL(request.url).searchParams.get('search_term') === 'cash' ? [] : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  render(<Component />, { initialEntries: ['/?search=cash'] });
  expect(screen.getByRole('searchbox', { name: 'Search accounts' })).toHaveValue('cash');

  // act
  await user.click(await screen.findByRole('button', { name: 'Clear search' }));

  // assert
  expect(await screen.findByRole('region', { name: 'Account balances' })).toHaveTextContent(
    'Wallet',
  );
  expect(screen.getByRole('searchbox', { name: 'Search accounts' })).toHaveValue('');
  expect(screen.getByRole('searchbox', { name: 'Search accounts' })).toHaveFocus();
  expect(screen.queryByText('No accounts match this search')).not.toBeInTheDocument();
});

test('requests every checked account type of more than two and repeats it in the URL', async () => {
  // arrange
  const user = userEvent.setup();
  const spendingTypeId = '20000000-0000-4000-8000-000000000002';
  const savingsTypeId = '20000000-0000-4000-8000-000000000003';
  const spendingWallet = {
    ...wallet,
    classification_id: spendingTypeId,
  } satisfies components['schemas']['Account'];
  const savingsCard = {
    ...creditCard,
    classification_id: savingsTypeId,
  } satisfies components['schemas']['Account'];
  const standardCard = {
    ...travelCard,
    classification_id: defaultMoneyTypeId,
  } satisfies components['schemas']['Account'];
  const requestedQueries: URLSearchParams[] = [];
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json([
        { id: defaultMoneyTypeId, name: 'Standard', kind: 'MONEY_ACCOUNT', is_default: true },
        { id: spendingTypeId, name: 'Spending', kind: 'MONEY_ACCOUNT', is_default: false },
        { id: savingsTypeId, name: 'Savings', kind: 'MONEY_ACCOUNT', is_default: false },
      ] satisfies components['schemas']['Classification'][]),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const query = new URL(request.url).searchParams;
      requestedQueries.push(query);
      const types = query.getAll('classification_ids');
      const items = [spendingWallet, savingsCard, standardCard].filter(
        (account) => types.length === 0 || types.includes(account.classification_id),
      );
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  const { router } = render(<Component />);
  await user.click(await screen.findByRole('button', { name: 'Filters' }));
  const types = await screen.findByRole('group', { name: 'Account type' });
  expect(within(types).queryByRole('radio', { name: 'All' })).not.toBeInTheDocument();

  // act
  await user.click(within(types).getByRole('checkbox', { name: 'Spending' }));
  await user.click(within(types).getByRole('checkbox', { name: 'Savings' }));

  // assert
  await waitFor(() => {
    expect(
      requestedQueries.some(
        (query) =>
          query.getAll('classification_ids').join() === `${spendingTypeId},${savingsTypeId}`,
      ),
    ).toBe(true);
  });
  await waitFor(() => {
    expect(screen.getByRole('region', { name: 'Account balances' })).not.toHaveTextContent(
      'Travel card',
    );
  });
  expect(screen.getByRole('region', { name: 'Account balances' })).toHaveTextContent('Wallet');
  expect(screen.getByRole('region', { name: 'Account balances' })).toHaveTextContent('Credit card');
  expect(new URLSearchParams(router.state.location.search).getAll('account_type')).toEqual([
    spendingTypeId,
    savingsTypeId,
  ]);
  await user.click(within(types).getByRole('checkbox', { name: 'Standard' }));
  expect(within(types).getAllByRole('checkbox', { checked: true })).toHaveLength(3);
  expect(new URLSearchParams(router.state.location.search).getAll('account_type')).toEqual([
    spendingTypeId,
    savingsTypeId,
    defaultMoneyTypeId,
  ]);
  expect(await screen.findByRole('link', { name: 'Travel card' })).toBeInTheDocument();
  expect(requestedQueries.some((query) => query.getAll('classification_ids').length === 3)).toBe(
    false,
  );
  await user.keyboard('{Escape}');
  const summary = screen.getByRole('button', { name: 'Edit filters: Standard, Spending, Savings' });
  await user.click(summary);
  expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument();
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: 'Clear' }));
  expect(new URLSearchParams(router.state.location.search).getAll('account_type')).toEqual([]);
  expect(summary).not.toBeInTheDocument();
});

const mainCard = {
  ...wallet,
  name: 'Main card',
  id: '5b6cd902-8c1a-4b9e-9d1f-0e6a3c2b1a06',
  balance: '3180.00',
  currency: 'EUR',
  color: '#5B6CD9',
  description: 'Salary card, Intesa',
  classification_id: spendingTypeId,
  base_currency_rate: '0.9161',
  base_currency_balance: '3471.20',
} satisfies components['schemas']['Account'];

test('opens an account from its row with its balance, description and actions', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json([
        { id: defaultMoneyTypeId, name: 'Standard', kind: 'MONEY_ACCOUNT', is_default: true },
        {
          id: mainCard.classification_id,
          name: 'Spending',
          kind: 'MONEY_ACCOUNT',
          is_default: false,
        },
      ] satisfies components['schemas']['Classification'][]),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, mainCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
      HttpResponse.json(mainCard),
    ),
  );
  render(<Component />);

  // act
  await user.click(await screen.findByRole('link', { name: 'Main card' }));

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(await within(details).findByRole('heading', { name: 'Main card' })).toBeInTheDocument();
  expect(details).toHaveTextContent('Spending · EUR');
  expect(details).toHaveTextContent('€3,180.00');
  expect(details).toHaveTextContent('$3,471.20 · rate 0.9161');
  expect(details).toHaveTextContent('Salary card, Intesa');
  expect(within(details).getByRole('link', { name: 'Adjust balance' })).toHaveAttribute(
    'href',
    `/?account=${mainCard.id}&new_transaction=ADJUSTMENT&new_transaction_account=${mainCard.id}`,
  );
  expect(within(details).getByRole('link', { name: 'Transactions' })).toHaveAttribute(
    'href',
    `/transactions?account_ids=${mainCard.id}`,
  );
  expect(screen.getByRole('link', { name: 'Main card' })).toHaveAttribute('aria-current', 'true');
});

test.each([
  { currency: 'EUR', rate: '0.9161', baseBalance: '$3,471.20 · rate 0.9161' },
  { currency: 'EUR', rate: '0', baseBalance: '$3,471.20' },
  { currency: 'USD', rate: '1', baseBalance: '$3,471.20' },
])(
  'shows the rate of a $currency account at rate $rate only outside the base currency',
  async ({ currency, rate, baseBalance }) => {
    // arrange
    const account = { ...mainCard, currency, base_currency_rate: rate };
    server.use(
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({
          items: [account],
          total: 1,
          page: 1,
          size: 100,
          pages: 1,
        } satisfies components['schemas']['Page_Account_']),
      ),
      http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
        HttpResponse.json(account),
      ),
    );

    // act
    render(<Component />, { initialEntries: [`/?account=${mainCard.id}`] });

    // assert
    const details = await screen.findByRole('dialog', { name: 'Account details' });
    await within(details).findByRole('heading', { name: 'Main card' });
    expect(within(details).getByText(baseBalance, { exact: true })).toBeInTheDocument();
  },
);

test('shows the estimate of a balance with unvalued amounts and the rate it gives in place of the valued ones', async () => {
  // arrange
  const account = {
    ...mainCard,
    balance: '-300.00',
    base_currency_rate: '0',
    base_currency_balance: '0.00',
    estimated_base_balance: '-324.00',
  };
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [account],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
      HttpResponse.json(account),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${mainCard.id}`] });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { name: 'Main card' });
  expect(details).toHaveTextContent('-€300.00≈ -$324.00 · rate 0.9259');
  expect(details).not.toHaveTextContent('$0.00');
});

test('closes the account with Escape, returns focus to its row and shows the top account', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, mainCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
      HttpResponse.json(mainCard),
    ),
  );
  render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Main card' }));
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Main card' }),
  ).toBeInTheDocument();

  // act
  await user.keyboard('{Escape}');

  // assert
  const topDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(topDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Main card' })).toHaveFocus();
});

test('keeps the focus on the rows while the arrow keys move through them and shows each account', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, travelCard, creditCard],
        total: 3,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  render(<Component />);
  await screen.findByRole('link', { name: 'Wallet' });
  await user.tab();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('link', { name: 'Wallet' })).toHaveFocus();

  // act
  await user.keyboard('{ArrowDown}{ArrowDown}');

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Credit card' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Credit card' })).toHaveFocus();
});

test('moves to the next account with an arrow key after a row was clicked', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, travelCard, creditCard],
        total: 3,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Travel card' }));
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });

  // act
  await user.keyboard('{ArrowDown}');

  // assert
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Credit card' }),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Credit card' })).toHaveFocus();
});

test('keeps the focus in the search field typed in after an arrow-key selection', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, travelCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  render(<Component />);
  await screen.findByRole('link', { name: 'Wallet' });
  await user.tab();
  await user.tab();
  await user.tab();
  await user.keyboard('{ArrowDown}');
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });

  // act
  await user.type(screen.getByRole('searchbox', { name: 'Search accounts' }), 'tra');

  // assert
  const searchField = screen.getByRole('searchbox', { name: 'Search accounts' });
  expect(searchField).toHaveFocus();
  expect(searchField).toHaveValue('tra');
});

test('shows the details of the top account while no account is chosen', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [creditCard, mainCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${creditCard.id}`, () =>
      HttpResponse.json(creditCard),
    ),
  );

  // act
  render(<Component />);

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(details).findByRole('heading', { level: 2, name: 'Credit card' }),
  ).toBeInTheDocument();
  expect(details).not.toHaveFocus();
  expect(screen.getByRole('link', { name: 'Credit card' })).not.toHaveAttribute('aria-current');
});

test('drops the account param of an account that does not exist', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [mainCard],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
      HttpResponse.json({ error_code: 'NOT_FOUND', message: 'Account not found' }, { status: 404 }),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${mainCard.id}`] });

  // assert
  const accountLink = await screen.findByRole('link', { name: 'Main card' });
  await waitFor(() => {
    expect(accountLink).not.toHaveAttribute('aria-current');
  });
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
  });
  expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
});

test('edits an account from its details and lists it under the new name', async () => {
  // arrange
  const user = userEvent.setup();
  let account: components['schemas']['Account'] = mainCard;
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [account],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${mainCard.id}`, () =>
      HttpResponse.json(account),
    ),
    http.put(`http://localhost/api/accounting/accounts/${mainCard.id}`, () => {
      account = { ...mainCard, name: 'Salary card' };
      return HttpResponse.json(account);
    }),
  );
  render(<Component />, { initialEntries: [`/?account=${mainCard.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await user.click(await within(details).findByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit account' });
  await within(form).findByText('Dimmed colors are used by other accounts.');
  const nameField = within(form).getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Salary card');
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await screen.findByRole('link', { name: 'Salary card' })).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit account' })).not.toBeInTheDocument();
  expect(
    within(screen.getByRole('dialog', { name: 'Account details' })).getByRole('heading', {
      name: 'Salary card',
    }),
  ).toBeInTheDocument();
});

test('closes the edit form when Back shows another account', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, travelCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  const { router } = render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Travel card' }));
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });
  await user.click(screen.getByRole('link', { name: 'Wallet' }));
  await within(details).findByRole('heading', { level: 2, name: 'Wallet' });
  await user.click(within(details).getByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit account' });
  const nameField = within(form).getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Cash');

  // act: the user presses the browser's Back
  await router.navigate(-1);

  // assert
  expect(
    await within(screen.getByRole('dialog', { name: 'Account details' })).findByRole('heading', {
      level: 2,
      name: 'Travel card',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit account' })).not.toBeInTheDocument();
});

test('keeps the edit form closed when Forward returns to the account it was open for', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, travelCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  const { router } = render(<Component />);
  await user.click(await screen.findByRole('link', { name: 'Travel card' }));
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });
  await user.click(screen.getByRole('link', { name: 'Wallet' }));
  await within(details).findByRole('heading', { level: 2, name: 'Wallet' });
  await user.click(within(details).getByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit account' });
  const nameField = within(form).getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Cash');
  // the browser's Back shows the other account, which closes the form
  await router.navigate(-1);
  await within(screen.getByRole('dialog', { name: 'Account details' })).findByRole('heading', {
    level: 2,
    name: 'Travel card',
  });

  // act: the user presses the browser's Forward
  await router.navigate(1);

  // assert
  expect(
    await within(screen.getByRole('dialog', { name: 'Account details' })).findByRole('heading', {
      level: 2,
      name: 'Wallet',
    }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('form', { name: 'Edit account' })).not.toBeInTheDocument();
});

test('drops the account param of an account that is not a money account', async () => {
  // arrange
  const groceries = {
    ...wallet,
    name: 'Groceries',
    id: '3c2b1a04-8c1a-4b9e-9d1f-0e6a7f0c2f4e',
    kind: 'EXPENSE',
    currency: null,
    color: null,
  } satisfies components['schemas']['Account'];
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${groceries.id}`, () =>
      HttpResponse.json(groceries),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${groceries.id}`] });

  // assert
  await screen.findByRole('link', { name: 'Wallet' });
  await waitFor(() => {
    expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
  });
  expect(screen.queryByRole('heading', { name: 'Groceries' })).not.toBeInTheDocument();
});

test.each([
  { case: 'the next account', search: '', focusedName: 'Credit card' },
  { case: 'the search when no account is left listed', search: 'trav', focusedName: undefined },
])(
  'deletes an account after the confirmation and moves focus to $case',
  async ({ search, focusedName }) => {
    // arrange
    const user = userEvent.setup();
    let isDeleted = false;
    let deletePath = '';
    server.use(
      http.get('http://localhost/api/accounting/accounts', ({ request }) => {
        const isSearched = new URL(request.url).searchParams.has('search_term');
        const remainingAccounts = isDeleted
          ? [wallet, creditCard]
          : [wallet, travelCard, creditCard];
        const items = isSearched
          ? remainingAccounts.filter((account) => account.id === travelCard.id)
          : remainingAccounts;
        return HttpResponse.json({
          items,
          total: items.length,
          page: 1,
          size: 100,
          pages: 1,
        } satisfies components['schemas']['Page_Account_']);
      }),
      http.get(`http://localhost/api/accounting/accounts/${travelCard.id}`, () =>
        HttpResponse.json(travelCard),
      ),
      http.delete('http://localhost/api/accounting/accounts/:accountId', ({ request }) => {
        deletePath = new URL(request.url).pathname;
        isDeleted = true;
        return HttpResponse.json({ ...travelCard, status: 'DELETED' });
      }),
    );
    render(<Component />, {
      initialEntries: [`/?search=${search}&account=${travelCard.id}`],
    });
    const details = await screen.findByRole('dialog', { name: 'Account details' });
    await user.click(await within(details).findByRole('button', { name: 'Delete account' }));
    const confirmation = screen.getByRole('alertdialog', { name: 'Delete this account?' });
    expect(confirmation).toHaveAccessibleDescription(
      'Travel card, $0.00. It leaves your accounts and the pickers, and its past transactions keep showing it.',
    );

    // act
    await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

    // assert
    await waitFor(() => {
      expect(screen.queryByRole('heading', { name: 'Travel card' })).not.toBeInTheDocument();
    });
    expect(screen.queryByRole('link', { name: 'Travel card' })).not.toBeInTheDocument();
    expect(
      focusedName === undefined
        ? screen.getByRole('searchbox', { name: 'Search accounts' })
        : screen.getByRole('link', { name: focusedName }),
    ).toHaveFocus();
    expect(deletePath).toBe(`/api/accounting/accounts/${travelCard.id}`);
  },
);

test('shows the top account without a confirmation after the chosen account is deleted', async () => {
  // arrange
  const user = userEvent.setup();
  let isDeleted = false;
  server.use(
    http.get('http://localhost/api/accounting/accounts', () => {
      const items = isDeleted ? [wallet, creditCard] : [wallet, travelCard, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.delete(`http://localhost/api/accounting/accounts/${travelCard.id}`, () => {
      isDeleted = true;
      return HttpResponse.json({ ...travelCard, status: 'DELETED' });
    }),
  );
  render(<Component />);
  // the top account shows first, so its details are loaded before the deletion returns to them
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Wallet' });
  await user.click(screen.getByRole('link', { name: 'Travel card' }));
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });
  await user.click(within(details).getByRole('button', { name: 'Delete account' }));
  const confirmation = screen.getByRole('alertdialog', { name: 'Delete this account?' });

  // act
  await user.click(within(confirmation).getByRole('button', { name: 'Delete' }));

  // assert
  const topDetails = await screen.findByRole('dialog', { name: 'Account details' });
  expect(
    await within(topDetails).findByRole('heading', { level: 2, name: 'Wallet' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Travel card' })).not.toBeInTheDocument();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

test.each([
  {
    case: 'its balance is not zero',
    account: wallet,
    items: [wallet, travelCard],
    hint: 'Bring the balance to zero to delete.',
  },
  {
    case: 'it is the only money account',
    account: travelCard,
    items: [travelCard],
    hint: "Your only money account can't be deleted.",
  },
])('disables Delete account with a hint while $case', async ({ account, items, hint }) => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${account.id}`, () =>
      HttpResponse.json(account),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${account.id}`] });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await screen.findByRole('link', { name: account.name });
  const deleteButton = await within(details).findByRole('button', { name: 'Delete account' });
  expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
  expect(deleteButton).toHaveAccessibleDescription(hint);
});

test('refetches the account when the deletion is refused', async () => {
  // arrange
  const user = userEvent.setup();
  let account: components['schemas']['Account'] = travelCard;
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, account],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${travelCard.id}`, () =>
      HttpResponse.json(account),
    ),
    http.delete('http://localhost/api/accounting/accounts/:accountId', () => {
      account = { ...travelCard, balance: '25', base_currency_balance: '25' };
      return HttpResponse.json(
        {
          error_code: 'ACCOUNT_DELETION_FORBIDDEN',
          message: 'Only an account with a zero balance can be deleted',
        },
        { status: 403 },
      );
    }),
  );
  render(<Component />, { initialEntries: [`/?account=${travelCard.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await user.click(await within(details).findByRole('button', { name: 'Delete account' }));

  // act
  await user.click(screen.getByRole('button', { name: 'Delete' }));

  // assert
  const deleteButton = await within(details).findByRole('button', {
    name: 'Delete account',
    description: 'Bring the balance to zero to delete.',
  });
  expect(deleteButton).toHaveAttribute('aria-disabled', 'true');
  expect(deleteButton).toHaveFocus();
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
});

test('keeps the accounts on screen and notifies once when their refetch fails', async () => {
  // arrange
  const user = userEvent.setup();
  onTestFinished(() => {
    Reflect.deleteProperty(document, 'visibilityState');
  });
  let accountsResponse = 'ok';
  server.use(
    http.get('http://localhost/api/accounting/accounts', () => {
      if (accountsResponse === 'failing') {
        return HttpResponse.json({ message: 'Server error' }, { status: 500 });
      }
      const account = accountsResponse === 'ok' ? mainCard : { ...mainCard, name: 'Daily card' };
      return HttpResponse.json({
        items: [account],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  render(<Component />);
  expect(await screen.findByRole('link', { name: 'Main card' })).toBeInTheDocument();
  accountsResponse = 'failing';

  // act: the user leaves the tab and comes back
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));

  // assert
  expect(await screen.findByText('Something went wrong. Please try again.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Main card' })).toBeInTheDocument();
  // a renamed account after the next return shows that the page stayed and kept refetching
  await user.click(screen.getByRole('button', { name: 'Dismiss' }));
  accountsResponse = 'renamed';
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  expect(await screen.findByRole('link', { name: 'Daily card' })).toBeInTheDocument();
});

const groceries = {
  ...wallet,
  name: 'Groceries',
  id: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
  kind: 'EXPENSE',
  balance: '0',
  currency: null,
  color: null,
  base_currency_rate: '0',
  base_currency_balance: '0.00',
} satisfies components['schemas']['Account'];

const groceryPayment = {
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c40',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  transaction_date: '2026-11-04',
  comment: null,
  base_currency_amount: '42.10',
  location: null,
  income_period: null,
  transaction_type: 'EXPENSE',
  status: 'ACTIVE',
  created_at: '2026-11-04T09:00:00Z',
  updated_at: '2026-11-04T09:00:00Z',
  postings: [
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
      amount: '-42.10',
      currency: 'USD',
      base_amount: '-42.10',
      account: wallet,
    },
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
      amount: '42.10',
      currency: 'USD',
      base_amount: '42.10',
      account: groceries,
    },
  ],
} satisfies components['schemas']['Transaction'];

const transferToCard = {
  ...groceryPayment,
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c41',
  transaction_date: '2026-10-31',
  base_currency_amount: '200.00',
  transaction_type: 'TRANSFER',
  postings: [
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a62',
      amount: '-200.00',
      currency: 'USD',
      base_amount: '-200.00',
      account: wallet,
    },
    {
      id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a63',
      amount: '200.00',
      currency: 'USD',
      base_amount: '200.00',
      account: creditCard,
    },
  ],
} satisfies components['schemas']['Transaction'];

function serveAccountTransactions() {
  // 768 px of jsdom's window over 52 px rows give pages of 15
  document.documentElement.style.fontSize = '16px';
  document.documentElement.style.setProperty('--size-transaction-row', '3.25rem');
  server.use(
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json({
        currencies: [
          { key: 'EUR', label: 'Euro', minor_units: 2 },
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
        transaction_types: [
          { key: 'EXPENSE', label: 'Expense' },
          { key: 'TRANSFER', label: 'Transfer' },
        ],
        transaction_orders: [],
      } satisfies components['schemas']['AccountingDictionaries']),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get('http://localhost/api/accounting/transactions', ({ request }) => {
      const items =
        new URL(request.url).searchParams.getAll('account_ids').join() === wallet.id
          ? [groceryPayment, transferToCard]
          : [];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 15,
        pages: 1,
      } satisfies components['schemas']['Page_Transaction_']);
    }),
    http.get('http://localhost/api/accounting/transactions/:transactionId', ({ params }) =>
      HttpResponse.json(
        params['transactionId'] === transferToCard.id ? transferToCard : groceryPayment,
      ),
    ),
  );
}

test('shows the transactions of the top account with its balance and actions and the details of its first transaction on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  serveAccountTransactions();

  // act
  const { router } = render(<Component />);

  // assert
  const walletTransactions = await screen.findByRole('region', {
    name: 'Transactions of Wallet',
  });
  expect(walletTransactions).toHaveTextContent('USD · recent transactions');
  expect(within(walletTransactions).getByRole('heading', { name: 'Wallet' })).toBeInTheDocument();
  expect(await within(walletTransactions).findAllByText('$412.50')).not.toHaveLength(0);
  expect(within(walletTransactions).getByRole('link', { name: 'Adjust balance' })).toHaveAttribute(
    'href',
    `/?new_transaction=ADJUSTMENT&new_transaction_account=${wallet.id}`,
  );
  expect(within(walletTransactions).getByRole('link', { name: 'Transactions' })).toHaveAttribute(
    'href',
    `/transactions?account_ids=${wallet.id}`,
  );
  expect(within(walletTransactions).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
  expect(
    within(walletTransactions).getByRole('button', { name: 'Delete account' }),
  ).toBeInTheDocument();
  const deleteButton = within(walletTransactions).getByRole('button', { name: 'Delete account' });
  await user.hover(deleteButton);
  expect(screen.getByRole('tooltip')).toHaveTextContent('Bring the balance to zero to delete.');
  expect(deleteButton).toHaveAccessibleDescription('Bring the balance to zero to delete.');
  await user.unhover(deleteButton);
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  expect(within(walletTransactions).getByRole('link', { name: 'All' })).toHaveAttribute(
    'href',
    `/transactions?account_ids=${wallet.id}`,
  );
  expect(
    await within(walletTransactions).findByRole('link', { name: 'Wallet → Credit card' }),
  ).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
  const transactionDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(transactionDetails).findByRole('link', { name: 'Groceries' }),
  ).toHaveAttribute('href', `/?entry=account.${groceries.id}`);
  // the account of the page is plain text in the postings
  expect(
    within(transactionDetails).queryByRole('link', { name: 'Wallet' }),
  ).not.toBeInTheDocument();
  expect(router.state.location.search).toBe('');
});

test('opens a transaction of the feed and drops it when another account is chosen on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  serveAccountTransactions();
  const { router } = render(<Component />, { initialEntries: [`/?account=${wallet.id}`] });
  const walletTransactions = await screen.findByRole('region', {
    name: 'Transactions of Wallet',
  });

  // act
  await user.click(
    await within(walletTransactions).findByRole('link', { name: 'Wallet → Credit card' }),
  );

  // assert
  const transactionDetails = await screen.findByRole('dialog', { name: 'Transaction details' });
  expect(
    await within(transactionDetails).findByRole('link', { name: 'Credit card' }),
  ).toHaveAttribute(
    'href',
    `/?account=${wallet.id}&transaction=${transferToCard.id}&entry=account.${creditCard.id}`,
  );
  expect(new URLSearchParams(router.state.location.search).get('transaction')).toBe(
    transferToCard.id,
  );

  // act
  await user.click(
    within(screen.getByRole('region', { name: 'Account balances' })).getByRole('link', {
      name: 'Credit card',
    }),
  );

  // assert
  expect(
    await screen.findByRole('region', { name: 'Transactions of Credit card' }),
  ).toHaveTextContent('USD · recent transactions');
  expect(router.state.location.search).toBe(`?account=${creditCard.id}`);
});

test('moves the focus between the chosen account and the chosen transaction with Left and Right on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  serveAccountTransactions();
  const search = `?account=${wallet.id}&transaction=${transferToCard.id}`;
  const { router } = render(<Component />, { initialEntries: [`/${search}`] });
  const walletTransactions = await screen.findByRole('region', {
    name: 'Transactions of Wallet',
  });
  const transferRow = await within(walletTransactions).findByRole('link', {
    name: 'Wallet → Credit card',
  });

  // the details of the chosen transaction hold the focus as they open
  expect(screen.getByRole('dialog', { name: 'Transaction details' })).toHaveFocus();

  // act
  await user.keyboard('{ArrowLeft}');

  // assert
  expect(screen.getByRole('link', { name: 'Wallet' })).toHaveFocus();

  // act
  await user.keyboard('{ArrowLeft}{ArrowRight}{ArrowRight}');

  // assert
  expect(transferRow).toHaveFocus();
  expect(router.state.location.search).toBe(search);
});

test('keeps the account details without transactions on a narrower desktop', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 1024);
  let transactionRequestCount = 0;
  serveAccountTransactions();
  server.use(
    http.get('http://localhost/api/accounting/transactions', () => {
      transactionRequestCount += 1;
      return HttpResponse.json(null, { status: 400 });
    }),
  );

  // act
  render(<Component />);

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(await within(details).findByRole('heading', { name: 'Wallet' })).toBeInTheDocument();
  expect(screen.queryByRole('region', { name: /^Transactions of/ })).not.toBeInTheDocument();
  expect(transactionRequestCount).toBe(0);
});

test('ignores the transaction param on a phone', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 390);
  let transactionRequestCount = 0;
  serveAccountTransactions();
  server.use(
    http.get('http://localhost/api/accounting/transactions/:transactionId', () => {
      transactionRequestCount += 1;
      return HttpResponse.json(null, { status: 400 });
    }),
  );

  // act
  render(<Component />, {
    initialEntries: [`/?account=${wallet.id}&transaction=${groceryPayment.id}`],
  });

  // assert
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  expect(await within(details).findByRole('heading', { name: 'Wallet' })).toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Transaction details' })).not.toBeInTheDocument();
  expect(transactionRequestCount).toBe(0);
});

test('retries the account of the feed header and shows its description on a wide desktop', async () => {
  // arrange
  const user = userEvent.setup();
  vi.stubGlobal('innerWidth', 1440);
  let walletRequestCount = 0;
  serveAccountTransactions();
  server.use(
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () => {
      walletRequestCount += 1;
      return walletRequestCount === 1
        ? HttpResponse.json(
            { error_code: 'INTERNAL_ERROR', message: 'Internal error' },
            { status: 500 },
          )
        : HttpResponse.json({ ...wallet, description: 'Cash for the week' });
    }),
  );
  render(<Component />);
  const walletTransactions = await screen.findByRole('region', {
    name: 'Transactions of Wallet',
  });
  expect(
    await within(walletTransactions).findByText("Couldn't load the account"),
  ).toBeInTheDocument();

  // act
  await user.click(within(walletTransactions).getByRole('button', { name: 'Try again' }));

  // assert
  expect(await within(walletTransactions).findByText('Cash for the week')).toBeInTheDocument();
  expect(within(walletTransactions).getByRole('button', { name: 'Edit' })).toBeInTheDocument();
});

test('marks the account the feed shows when the search hides the chosen one on a wide desktop', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 1440);
  serveAccountTransactions();
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items =
        new URL(request.url).searchParams.get('search_term') === 'wal'
          ? [wallet]
          : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${creditCard.id}&search=wal`] });

  // assert
  expect(await screen.findByRole('region', { name: 'Transactions of Wallet' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Wallet' })).toHaveAttribute('data-shown-by-default');
});

test('shows the list skeleton instead of the previous accounts while a search loads', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', async ({ request }) => {
      if (new URL(request.url).searchParams.has('search_term')) {
        await delay('infinite');
      }
      const items = [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  const { router } = render(<Component />);
  expect(await screen.findByRole('region', { name: 'Account balances' })).toHaveTextContent(
    'Wallet',
  );

  // act
  await act(() => router.navigate('/?search=cre'));

  // assert
  expect(screen.queryByRole('region', { name: 'Account balances' })).not.toBeInTheDocument();
  expect(screen.queryByText('No accounts match this search')).not.toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Accounts, 2 accounts' }),
  ).toBeInTheDocument();
});

const deletedTravelCard = {
  ...travelCard,
  status: 'DELETED',
} satisfies components['schemas']['Account'];

const deletedSavings = {
  ...wallet,
  name: 'Savings',
  id: '6c7d8e9f-0a1b-4c2d-8e3f-4a5b6c7d8e90',
  balance: '0',
  base_currency_balance: '0',
  status: 'DELETED',
} satisfies components['schemas']['Account'];

test('lists only the deleted accounts struck through with Deleted on, keeps the count of the active ones and stores the choice', async () => {
  // arrange
  const user = userEvent.setup();
  const requestedQueries: URLSearchParams[] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const query = new URL(request.url).searchParams;
      requestedQueries.push(query);
      const items = query.getAll('statuses').includes('DELETED')
        ? [deletedTravelCard]
        : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  const { router } = render(<Component />);
  await screen.findByRole('link', { name: 'Wallet' });
  const filters = screen.getByRole('button', { name: 'Filters' });
  expect(screen.queryByRole('switch', { name: 'Deleted' })).not.toBeInTheDocument();
  await user.click(filters);
  const panel = screen.getByRole('dialog', { name: 'Filters' });
  const deleted = within(panel).getByRole('switch', { name: 'Deleted' });
  expect(deleted).not.toBeChecked();

  // act
  await user.click(deleted);
  await user.click(within(panel).getByRole('button', { name: 'Close filters' }));

  // assert
  const deletedLink = await screen.findByRole('link', { name: 'Travel card (deleted)' });
  expect(within(deletedLink).getByText('Travel card').closest('s')).not.toBeNull();
  expect(screen.queryByRole('link', { name: 'Wallet' })).not.toBeInTheDocument();
  expect(
    requestedQueries.some(
      (query) =>
        query.getAll('statuses').join() === 'DELETED' && query.getAll('kinds').join() === 'ASSET',
    ),
  ).toBe(true);
  expect(
    screen.getByRole('heading', { level: 1, name: 'Accounts, 2 accounts' }),
  ).toBeInTheDocument();
  expect(new URLSearchParams(router.state.location.search).get('deleted')).toBe('on');
  expect(localStorage.getItem('deleted-only:accounts')).toBe('on');
  expect(filters).toHaveAccessibleDescription('1 selected');
  expect(screen.getByRole('button', { name: 'Edit filters: Deleted' })).toBeInTheDocument();

  // act
  screen.getByRole('button', { name: 'Clear' }).focus();
  await user.keyboard('{Enter}');

  // assert
  expect(filters).toHaveFocus();
  expect(await screen.findByRole('link', { name: 'Wallet' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Edit filters: Deleted' })).not.toBeInTheDocument();
  expect(localStorage.getItem('deleted-only:accounts')).toBe('off');
});

test('says that no account is deleted when Deleted was turned on on an earlier visit', async () => {
  // arrange
  localStorage.setItem('deleted-only:accounts', 'on');
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items = new URL(request.url).searchParams.getAll('statuses').includes('DELETED')
        ? []
        : [wallet];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByText('No deleted accounts')).toBeInTheDocument();
  expect(screen.getByText('Accounts you delete show up here.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Edit filters: Deleted' })).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Wallet' })).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Account details' })).not.toBeInTheDocument();
});

test('opens a deleted account with its balance and Restore, restores it and moves the focus to the next row', async () => {
  // arrange
  const user = userEvent.setup();
  let deletedAccounts: components['schemas']['Account'][] = [deletedTravelCard, deletedSavings];
  let restorePath: string | undefined;
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items = new URL(request.url).searchParams.getAll('statuses').includes('DELETED')
        ? deletedAccounts
        : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get(`http://localhost/api/accounting/accounts/${travelCard.id}`, () =>
      HttpResponse.json(
        deletedAccounts.includes(deletedTravelCard) ? deletedTravelCard : travelCard,
      ),
    ),
    http.get(`http://localhost/api/accounting/accounts/${deletedSavings.id}`, () =>
      HttpResponse.json(deletedSavings),
    ),
    http.post('http://localhost/api/accounting/accounts/:accountId/restore', ({ request }) => {
      restorePath = new URL(request.url).pathname;
      deletedAccounts = [deletedSavings];
      return HttpResponse.json(travelCard);
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/?deleted=on'] });
  await user.click(await screen.findByRole('link', { name: 'Travel card (deleted)' }));
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  const title = await within(details).findByRole('heading', { level: 2, name: 'Travel card' });
  expect(within(title).getByText('Travel card').closest('s')).not.toBeNull();
  expect(details).toHaveTextContent('Deleted');
  expect(details).toHaveTextContent('$0.00');
  expect(within(details).getByRole('link', { name: 'Transactions' })).toHaveAttribute(
    'href',
    `/transactions?account_ids=${travelCard.id}`,
  );
  expect(within(details).queryByRole('link', { name: 'Adjust balance' })).not.toBeInTheDocument();
  expect(within(details).queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  expect(within(details).queryByRole('button', { name: 'Delete account' })).not.toBeInTheDocument();

  // act
  await user.click(within(details).getByRole('button', { name: 'Restore' }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('link', { name: 'Travel card (deleted)' })).not.toBeInTheDocument();
  });
  expect(restorePath).toBe(`/api/accounting/accounts/${travelCard.id}/restore`);
  expect(new URLSearchParams(router.state.location.search).has('account')).toBe(false);
  await waitFor(() => {
    expect(screen.getByRole('link', { name: 'Savings (deleted)' })).toHaveFocus();
  });
});

test('opens Restore account when the name is taken and restores the account under a new name', async () => {
  // arrange
  const user = userEvent.setup();
  let deletedAccounts: components['schemas']['Account'][] = [deletedTravelCard];
  const restoreBodies: unknown[] = [];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const query = new URL(request.url).searchParams;
      const items = query.getAll('statuses').includes('DELETED')
        ? deletedAccounts
        : query.get('search_term') === 'travel card'
          ? [{ ...travelCard, id: '9e0f1a2b-4e6a-4c7d-8e9f-5a1d9c3e3c50' }]
          : query.has('search_term')
            ? []
            : [wallet, creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get(`http://localhost/api/accounting/accounts/${travelCard.id}`, () =>
      HttpResponse.json(deletedTravelCard),
    ),
    http.post(
      `http://localhost/api/accounting/accounts/${travelCard.id}/restore`,
      async ({ request }) => {
        const body: unknown = await request.json();
        restoreBodies.push(body);
        if (restoreBodies.length === 1) {
          return HttpResponse.json(
            {
              error_code: 'NAME_ALREADY_EXISTS',
              message: 'This name is already taken',
            } satisfies components['schemas']['ErrorResponse'],
            { status: 409 },
          );
        }
        deletedAccounts = [];
        return HttpResponse.json({ ...travelCard, name: 'Travel card 2' });
      },
    ),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/?deleted=on&account=${travelCard.id}`],
  });
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByRole('heading', { level: 2, name: 'Travel card' });

  // act
  await user.click(within(details).getByRole('button', { name: 'Restore' }));

  // assert
  const restoreForm = await screen.findByRole('form', { name: 'Restore account' });
  const name = within(restoreForm).getByRole('textbox', { name: 'Name' });
  expect(name).toHaveValue('Travel card');
  await vi.waitFor(() => {
    expect(name).toHaveAccessibleDescription('An active account already has this name');
  });

  // act
  await user.clear(name);
  await user.type(name, 'Travel card 2');
  await vi.waitFor(() => {
    expect(within(restoreForm).getByRole('button', { name: 'Restore account' })).toBeEnabled();
  });
  await user.click(within(restoreForm).getByRole('button', { name: 'Restore account' }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('form', { name: 'Restore account' })).not.toBeInTheDocument();
  });
  expect(restoreBodies).toEqual([{}, { name: 'Travel card 2' }]);
  expect(new URLSearchParams(router.state.location.search).has('account')).toBe(false);
  // the restored account was the only deleted one, so no row is left to take the focus
  await waitFor(() => {
    expect(screen.getByRole('searchbox', { name: 'Search accounts' })).toHaveFocus();
  });
  expect(await screen.findByText('No deleted accounts')).toBeInTheDocument();
});

test('shows a deleted account struck through with the Deleted badge and Restore above its transactions on a wide desktop', async () => {
  // arrange
  vi.stubGlobal('innerWidth', 1440);
  serveAccountTransactions();
  const deletedWallet = { ...wallet, status: 'DELETED' } satisfies components['schemas']['Account'];
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items = new URL(request.url).searchParams.getAll('statuses').includes('DELETED')
        ? [deletedWallet]
        : [creditCard];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(deletedWallet),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/?deleted=on'] });

  // assert
  const walletTransactions = await screen.findByRole('region', {
    name: 'Transactions of Wallet',
  });
  const title = within(walletTransactions).getByRole('heading', { level: 2, name: 'Wallet' });
  expect(within(title).getByText('Wallet').closest('s')).not.toBeNull();
  expect(walletTransactions).toHaveTextContent('USD · recent transactionsDeleted');
  expect(
    await within(walletTransactions).findByRole('button', { name: 'Restore' }),
  ).toBeInTheDocument();
  expect(
    within(walletTransactions).queryByRole('button', { name: 'Edit' }),
  ).not.toBeInTheDocument();
  expect(
    within(walletTransactions).queryByRole('link', { name: 'Adjust balance' }),
  ).not.toBeInTheDocument();
  expect(
    await within(walletTransactions).findByRole('link', { name: 'Groceries' }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole('heading', { level: 1, name: 'Accounts, 1 account' }),
  ).toBeInTheDocument();
});

test('keeps a deleted account opened by its link with Deleted off open after Restore and moves the focus to Transactions', async () => {
  // arrange
  const user = userEvent.setup();
  let shownTravelCard: components['schemas']['Account'] = deletedTravelCard;
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${travelCard.id}`, () =>
      HttpResponse.json(shownTravelCard),
    ),
    http.post(`http://localhost/api/accounting/accounts/${travelCard.id}/restore`, () => {
      shownTravelCard = travelCard;
      return HttpResponse.json(travelCard);
    }),
  );
  const { router } = render(<Component />, { initialEntries: [`/?account=${travelCard.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await within(details).findByText('Deleted');

  // act
  await user.click(within(details).getByRole('button', { name: 'Restore' }));

  // assert
  expect(
    await within(details).findByRole('button', { name: 'Delete account' }),
  ).toBeInTheDocument();
  expect(within(details).queryByText('Deleted')).not.toBeInTheDocument();
  expect(new URLSearchParams(router.state.location.search).get('account')).toBe(travelCard.id);
  await waitFor(() => {
    expect(within(details).getByRole('link', { name: 'Transactions' })).toHaveFocus();
  });
});

const savingsTypeId = '20000000-0000-4000-8000-000000000009';

const savingsAccount = {
  ...wallet,
  name: 'Savings account',
  id: '9d1f0e6a-3c2b-4b9e-8c1a-7f0c2f4e1a07',
  balance: '1000.00',
  base_currency_balance: '1000.00',
  classification_id: savingsTypeId,
} satisfies components['schemas']['Account'];

const groupedMainCard = {
  ...mainCard,
  currency: 'USD',
  balance: '3471.20',
  base_currency_rate: '1',
  description: null,
} satisfies components['schemas']['Account'];

const typeSummary = {
  total: { ...balanceSummary, account_count: 4, total_balance: '4565.30' },
  filtered: { ...balanceSummary, account_count: 4, total_balance: '4565.30' },
  types: [
    {
      ...balanceSummary,
      account_count: 1,
      total_balance: '3471.20',
      classification_id: spendingTypeId,
    },
    { ...balanceSummary, classification_id: defaultMoneyTypeId },
    {
      ...balanceSummary,
      account_count: 1,
      total_balance: '1000.00',
      classification_id: savingsTypeId,
    },
  ],
} satisfies components['schemas']['AccountSummary'];

const groupedAccounts = [wallet, groupedMainCard, creditCard, savingsAccount];

const typeClassifications = [
  { id: defaultMoneyTypeId, name: 'Standard', kind: 'MONEY_ACCOUNT', is_default: true },
  { id: spendingTypeId, name: 'Spending', kind: 'MONEY_ACCOUNT', is_default: false },
  { id: savingsTypeId, name: 'Savings', kind: 'MONEY_ACCOUNT', is_default: false },
] satisfies components['schemas']['Classification'][];

const collapsedTypesKey = 'collapsed-account-types:0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11';

test('groups the active accounts by type in the order of the summary with their counts and balances under the total', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: groupedAccounts,
        total: 4,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const balances = await screen.findByRole('region', { name: 'Account balances' });
  await within(balances).findByRole('button', { name: /^Spending/ });
  expect(
    within(balances)
      .getAllByRole('button', { expanded: true })
      .map((toggle) => toggle.textContent),
  ).toEqual([
    'Spending1 account$3,471.20',
    'Standard2 accounts$94.10',
    'Savings1 account$1,000.00',
  ]);
  expect(
    within(screen.getByRole('region', { name: 'Standard' }))
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toEqual(['Wallet', 'Credit card']);
  expect(screen.getByRole('region', { name: 'Standard' })).not.toHaveTextContent('Standard ·');
  expect(await screen.findByRole('region', { name: 'Account totals' })).toHaveTextContent(
    'Total balance · USD$4,565.30',
  );
});

test('shows a partial total with its notice instead of a complete one', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        ...typeSummary,
        total: { ...typeSummary.total, has_unvalued_balance: true },
      }),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const totals = await screen.findByRole('region', { name: 'Account totals' });
  expect(await within(totals).findByText('Partial')).toBeInTheDocument();
  expect(totals).toHaveTextContent(
    'Estimate unavailable: some balances have no rate yet and are left out of this total.',
  );
});

test('shows the matched accounts as one list with their types and total and restores the collapsed groups when the search is cleared', async () => {
  // arrange
  const user = userEvent.setup();
  const summaryTerms: (string | null)[] = [];
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', ({ request }) => {
      const searchTerm = new URL(request.url).searchParams.get('search_term');
      summaryTerms.push(searchTerm);
      return HttpResponse.json(
        searchTerm === 'card'
          ? {
              ...typeSummary,
              filtered: {
                ...balanceSummary,
                account_count: 2,
                total_balance: '3152.80',
                estimated_total_balance: '3152.80',
              },
            }
          : typeSummary,
      );
    }),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const items =
        new URL(request.url).searchParams.get('search_term') === 'card'
          ? [groupedMainCard, creditCard]
          : groupedAccounts;
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  render(<Component />);
  await user.click(await screen.findByRole('button', { name: /^Spending/ }));

  // act
  await user.type(screen.getByRole('searchbox', { name: 'Search accounts' }), 'card');

  // assert
  const totals = screen.getByRole('region', { name: 'Account totals' });
  expect(await within(totals).findByText('2 accounts matched')).toBeInTheDocument();
  expect(totals).toHaveTextContent('≈ $3,152.80');
  expect(totals).toHaveTextContent('The filtered total also includes the estimated balance.');
  expect(screen.queryByRole('button', { name: /^Standard/ })).not.toBeInTheDocument();
  expect(screen.getByRole('region', { name: 'Account balances' })).toHaveTextContent(
    'Spending · USD',
  );
  expect(summaryTerms).toContain('card');

  // the groups come back with Spending still collapsed
  await user.clear(screen.getByRole('searchbox', { name: 'Search accounts' }));
  expect(await screen.findByRole('button', { name: /^Spending/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(screen.queryByRole('link', { name: 'Main card' })).not.toBeInTheDocument();
  expect(within(totals).queryByText(/matched/)).not.toBeInTheDocument();
});

test('keeps the collapsed groups of the user across visits and drops the types that no longer exist', async () => {
  // arrange
  const user = userEvent.setup();
  const removedTypeId = '20000000-0000-4000-8000-00000000000f';
  localStorage.setItem(collapsedTypesKey, JSON.stringify([removedTypeId, savingsTypeId]));
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: groupedAccounts,
        total: 4,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  const { unmount } = render(<Component />);
  expect(await screen.findByRole('button', { name: /^Savings/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );

  // act
  await user.click(screen.getByRole('button', { name: /^Spending/ }));
  unmount();
  render(<Component />);

  // assert
  expect(await screen.findByRole('button', { name: /^Spending/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(screen.getByRole('button', { name: /^Savings/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(screen.queryByRole('link', { name: 'Savings account' })).not.toBeInTheDocument();
  expect(JSON.parse(localStorage.getItem(collapsedTypesKey) ?? '[]')).toEqual([
    savingsTypeId,
    spendingTypeId,
  ]);
});

test('moves the selection and the focus to the next open group when the group of the chosen account collapses', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: groupedAccounts,
        total: 4,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.get(`http://localhost/api/accounting/accounts/${savingsAccount.id}`, () =>
      HttpResponse.json(savingsAccount),
    ),
  );
  const { router } = render(<Component />, { initialEntries: [`/?account=${creditCard.id}`] });
  expect(await screen.findByRole('link', { name: 'Credit card' })).toHaveAttribute(
    'aria-current',
    'true',
  );

  // act
  await user.click(screen.getByRole('button', { name: /^Standard/ }));

  // assert
  await waitFor(() => {
    expect(new URLSearchParams(router.state.location.search).get('account')).toBe(
      savingsAccount.id,
    );
  });
  expect(screen.getByRole('link', { name: 'Savings account' })).toHaveFocus();
  expect(screen.queryByRole('link', { name: 'Credit card' })).not.toBeInTheDocument();
});

test('clears the selection and keeps the focus on the toggle when the last open group collapses', async () => {
  // arrange
  const user = userEvent.setup();
  localStorage.setItem(collapsedTypesKey, JSON.stringify([spendingTypeId, savingsTypeId]));
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: groupedAccounts,
        total: 4,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  const { router } = render(<Component />, { initialEntries: [`/?account=${wallet.id}`] });
  await screen.findByRole('link', { name: 'Wallet' });

  // act
  await user.click(screen.getByRole('button', { name: /^Standard/ }));

  // assert
  await waitFor(() => {
    expect(new URLSearchParams(router.state.location.search).has('account')).toBe(false);
  });
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveFocus();
  expect(
    screen.getByText('All groups are collapsed. Balances remain visible.'),
  ).toBeInTheDocument();
});

test('opens the collapsed group of an account opened by its link', async () => {
  // arrange
  localStorage.setItem(collapsedTypesKey, JSON.stringify([defaultMoneyTypeId]));
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: groupedAccounts,
        total: 4,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(<Component />, { initialEntries: [`/?account=${creditCard.id}`] });

  // assert
  expect(await screen.findByRole('link', { name: 'Credit card' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

test('lists every account of a type with more than 100 accounts', async () => {
  // arrange
  const manyAccounts = Array.from({ length: 150 }, (_, index) => ({
    ...wallet,
    name: `Account ${String(index + 1)}`,
    id: `7f0c2f4e-8c1a-4b9e-9d1f-${String(index).padStart(12, '0')}`,
  })) satisfies components['schemas']['Account'][];
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json({
        ...typeSummary,
        types: [{ ...balanceSummary, account_count: 150, classification_id: defaultMoneyTypeId }],
      }),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page') ?? '1');
      return HttpResponse.json({
        items: manyAccounts.slice((page - 1) * 100, page * 100),
        total: 150,
        page,
        size: 100,
        pages: 2,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByRole('link', { name: 'Account 150' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveTextContent('150 accounts');
});

test('keeps the chosen account shown when an edit moves it into a collapsed group', async () => {
  // arrange
  const user = userEvent.setup();
  localStorage.setItem(collapsedTypesKey, JSON.stringify([savingsTypeId]));
  let editedWallet: components['schemas']['Account'] = wallet;
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json(typeClassifications),
    ),
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(typeSummary),
    ),
    http.get('http://localhost/api/accounting/accounts', () => {
      const items = [editedWallet, groupedMainCard, creditCard, savingsAccount];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
    http.get(`http://localhost/api/accounting/accounts/${wallet.id}`, () =>
      HttpResponse.json(editedWallet),
    ),
    // the server answers the edit with the wallet moved to Savings
    http.put(`http://localhost/api/accounting/accounts/${wallet.id}`, () => {
      editedWallet = { ...wallet, name: 'Pocket', classification_id: savingsTypeId };
      return HttpResponse.json(editedWallet);
    }),
  );
  render(<Component />, { initialEntries: [`/?account=${wallet.id}`] });
  const details = await screen.findByRole('dialog', { name: 'Account details' });
  await user.click(await within(details).findByRole('button', { name: 'Edit' }));
  const form = await screen.findByRole('form', { name: 'Edit account' });
  await within(form).findByText('Dimmed colors are used by other accounts.');
  const nameField = within(form).getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Pocket');
  await vi.waitFor(() => {
    expect(within(form).getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(within(form).getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await screen.findByRole('link', { name: 'Pocket' })).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(screen.getByRole('button', { name: /^Savings/ })).toHaveAttribute('aria-expanded', 'true');
});

test('shows the currencies error instead of the totals and the groups while the currencies fail', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(null, { status: 500 }),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  const totals = await screen.findByRole('region', { name: 'Account totals' });
  expect(await within(totals).findByText("Couldn't load the currencies")).toBeInTheDocument();
  expect(within(totals).getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  expect(totals).not.toHaveTextContent('Total balance');
  await waitFor(() => {
    expect(screen.getAllByText("Couldn't load the currencies")).toHaveLength(2);
  });
  expect(screen.queryByRole('button', { name: /^Standard/ })).not.toBeInTheDocument();
});

test('shows the groups without balances while the summary fails', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts/summary', () =>
      HttpResponse.json(null, { status: 500 }),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(<Component />);

  // assert
  expect(await screen.findByRole('button', { name: /^Standard/ })).toHaveTextContent(
    /^Standard2 accounts$/,
  );
  expect(await screen.findByText('Account totals could not be loaded.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Wallet' })).toBeInTheDocument();
});

test('collapses a group for the visit while the browser storage refuses to save', async () => {
  // arrange
  const user = userEvent.setup();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  onTestFinished(() => {
    vi.restoreAllMocks();
  });
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [wallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );
  render(<Component />);

  // act
  await user.click(await screen.findByRole('button', { name: /^Standard/ }));

  // assert
  expect(screen.getByRole('button', { name: /^Standard/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(screen.queryByRole('link', { name: 'Wallet' })).not.toBeInTheDocument();
});
