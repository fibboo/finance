import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import type { MovementTransactionType } from '../api/new-transaction';
import { MovementForm } from './movement-form';

const currencyMinorUnits = { EUR: 2, GEL: 2, JPY: 0, KWD: 3, USD: 2 };

const euroCard = {
  name: 'Euro card',
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a04',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '1240.00',
  currency: 'EUR',
  color: '#5B6CD9',
  base_currency_rate: '0.9090909091',
  status: 'ACTIVE',
  base_currency_balance: '1364.00',
} satisfies components['schemas']['Account'];

const groceries = {
  ...euroCard,
  name: 'Groceries',
  id: '3c2b1a04-8c1a-4b9e-9d1f-0e6a7f0c2f4e',
  kind: 'EXPENSE',
  balance: '0',
  currency: null,
  color: null,
  classification_id: 'd98162e0-2f4b-4a4d-8ace-1a18cd1af002',
  base_currency_rate: '0',
  base_currency_balance: '0',
} satisfies components['schemas']['Account'];

const market = {
  name: 'Central market',
  description: null,
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  id: '9e0f1a2b-2b4f-4e6a-8c7d-5a1d9c3e3c40',
  status: 'ACTIVE',
  created_at: '2026-10-01T09:00:00Z',
  updated_at: '2026-10-01T09:00:00Z',
} satisfies components['schemas']['Location'];

const transactionTypes = [
  { key: 'EXPENSE', label: 'Expense' },
  { key: 'INCOME', label: 'Income' },
  { key: 'TRANSFER', label: 'Transfer' },
  { key: 'ADJUSTMENT', label: 'Adjustment' },
] satisfies components['schemas']['DictionaryItem'][];

const optionChoices = {
  expenseCategoryTypes: [
    {
      id: 'd98162e0-2f4b-4a4d-8ace-1a18cd1af002',
      name: 'Everyday',
      kind: 'EXPENSE_CATEGORY',
      is_default: true,
    },
    {
      id: 'd98162e0-2f4b-4a4d-8ace-1a18cd1af003',
      name: 'Periodic',
      kind: 'EXPENSE_CATEGORY',
      is_default: false,
    },
  ],
} satisfies import('@/lib/account-option-metadata').AccountOptionChoices;

const currencies = [
  { key: 'EUR', label: 'Euro', minor_units: 2 },
  { key: 'GEL', label: 'Georgian lari', minor_units: 2 },
] satisfies components['schemas']['CurrencyItem'][];

const euroSavings = {
  ...euroCard,
  name: 'Euro savings',
  id: '6e2a9c1d-4b9e-4e6a-8c7d-1f0e6a3c2b55',
  balance: '2000.00',
  base_currency_balance: '2200.00',
} satisfies components['schemas']['Account'];

const gelSavings = {
  ...euroCard,
  name: 'Lari savings',
  id: '1d7b0b5c-4a52-4e6a-9f3a-2f1a6f0c8d22',
  balance: '8400.00',
  currency: 'GEL',
  color: '#2E8C7A',
  base_currency_rate: '2.75',
  base_currency_balance: '3054.55',
} satisfies components['schemas']['Account'];

const dollarCash = {
  ...euroCard,
  name: 'Cash',
  id: '8c1a4b9e-9d1f-4e6a-8c7d-0e6a3c2b1a33',
  balance: '300.00',
  currency: 'USD',
  color: '#C9853A',
  base_currency_rate: '1',
  base_currency_balance: '300.00',
} satisfies components['schemas']['Account'];

const salary = {
  ...groceries,
  name: 'Salary',
  id: '4a52f0e1-1d7b-4a52-9f3a-0b5c1f0e8d44',
  kind: 'INCOME',
  color: null,
} satisfies components['schemas']['Account'];

const expense = {
  id: '5a1d9c3e-2b4f-4e6a-8c7d-9e0f1a2b3c40',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  transaction_date: '2026-10-20',
  comment: null,
  base_currency_amount: '47.08',
  location: market,
  income_period: null,
  transaction_type: 'EXPENSE',
  status: 'ACTIVE',
  created_at: '2026-10-20T09:00:00Z',
  updated_at: '2026-10-20T09:00:00Z',
  postings: [],
} satisfies components['schemas']['Transaction'];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 20, 12));
});

afterEach(() => {
  vi.useRealTimers();
});

test.each([
  {
    paidWith: 'the account currency',
    sellerAmount: null,
    destination: { destination_amount: '42.80', destination_currency: 'EUR' },
  },
  {
    paidWith: 'another currency',
    sellerAmount: '125,50',
    destination: { destination_amount: '125.50', destination_currency: 'GEL' },
  },
])('sends an expense paid in $paidWith and closes', async ({ sellerAmount, destination }) => {
  // arrange
  let requestBody: unknown = null;
  server.use(
    http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
      requestBody = await request.json();
      return HttpResponse.json(expense);
    }),
  );
  const onClose = vi.fn<() => void>();
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={onClose}
    />,
  );
  await user.click(screen.getByRole('button', { name: 'Calculate amount' }));
  await user.type(screen.getByLabelText('Calculation'), '40+2.8');
  await user.click(screen.getByRole('button', { name: 'Apply 42.80' }));
  expect(onClose).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^Category/ }));
  await user.click(screen.getByRole('button', { name: /^Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^Location/ }));
  await user.click(screen.getByRole('button', { name: /^Central market/ }));
  if (sellerAmount !== null) {
    await user.click(screen.getByRole('switch', { name: 'Different currency' }));
    await user.click(screen.getByRole('button', { name: 'Calculate original amount' }));
    await user.type(screen.getByLabelText('Calculation'), `${sellerAmount}+0`);
    await user.click(screen.getByRole('button', { name: 'Apply 125.50' }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Seller’s currency' }), 'GEL');
  }

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
  expect(requestBody).toEqual({
    from_account_id: euroCard.id,
    to_account_id: groceries.id,
    location_id: market.id,
    source_amount: '42.80',
    source_currency: 'EUR',
    ...destination,
    transaction_date: '2026-10-20',
    comment: null,
  });
});

test.each([
  {
    currency: 'JPY',
    placeholder: '0',
    typedText: '1234.5678',
    shownText: '12,345,678',
    sourceAmount: '12345678',
  },
  {
    currency: 'EUR',
    placeholder: '0.00',
    typedText: '1234.5678',
    shownText: '1,234.56',
    sourceAmount: '1234.56',
  },
  {
    currency: 'KWD',
    placeholder: '0.000',
    typedText: '1234.5678',
    shownText: '1,234.567',
    sourceAmount: '1234.567',
  },
  { currency: 'JPY', placeholder: '0', typedText: '42', shownText: '42', sourceAmount: '42' },
  {
    currency: 'EUR',
    placeholder: '0.00',
    typedText: '42.8',
    shownText: '42.80',
    sourceAmount: '42.80',
  },
  {
    currency: 'KWD',
    placeholder: '0.000',
    typedText: '42.8',
    shownText: '42.800',
    sourceAmount: '42.800',
  },
])(
  'takes $typedText as $shownText from a $currency account',
  async ({ currency, placeholder, typedText, shownText, sourceAmount }) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(expense);
      }),
    );
    const onClose = vi.fn<() => void>();
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType="EXPENSE"
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[{ ...euroCard, currency }]}
        categories={[groceries]}
        incomeSources={[]}
        locations={[market]}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={onClose}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^From/ }));
    await user.click(screen.getByRole('button', { name: /^Euro card/ }));
    await user.click(screen.getByRole('button', { name: /^Category/ }));
    await user.click(screen.getByRole('button', { name: /^Groceries/ }));
    await user.click(screen.getByRole('button', { name: /^Location/ }));
    await user.click(screen.getByRole('button', { name: /^Central market/ }));
    expect(screen.getByLabelText('Amount')).toHaveAttribute('placeholder', placeholder);
    await user.type(screen.getByLabelText('Amount'), typedText);
    await user.tab();

    // act
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    // assert
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(screen.getByLabelText('Amount')).toHaveValue(shownText);
    expect(requestBody).toMatchObject({ source_amount: sourceAmount, source_currency: currency });
  },
);

test.each([
  {
    typedText: '1500',
    switchedText: '1,500',
    backspaceCount: 0,
    sourceAmount: '1500',
  },
  {
    typedText: '1500.25',
    switchedText: '1,500.25',
    backspaceCount: 3,
    sourceAmount: '1500',
  },
])(
  'reformats $typedText for the yen account chosen in place of a dollar one',
  async ({ typedText, switchedText, backspaceCount, sourceAmount }) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(expense);
      }),
    );
    const yenCard = { ...dollarCash, name: 'Yen card', id: euroCard.id, currency: 'JPY' };
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType="EXPENSE"
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[dollarCash, yenCard]}
        categories={[groceries]}
        incomeSources={[]}
        locations={[market]}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={vi.fn()}
      />,
    );
    const amount = screen.getByLabelText('Amount');
    await user.click(screen.getByRole('button', { name: /^From/ }));
    await user.click(screen.getByRole('button', { name: /^Cash/ }));
    await user.type(amount, typedText);
    await user.tab();
    await user.click(screen.getByRole('button', { name: /^From/ }));
    await user.click(screen.getByRole('button', { name: /^Yen card/ }));
    await user.click(screen.getByRole('button', { name: /^Category/ }));
    await user.click(screen.getByRole('button', { name: /^Groceries/ }));
    await user.click(screen.getByRole('button', { name: /^Location/ }));
    await user.click(screen.getByRole('button', { name: /^Central market/ }));
    expect(amount).toHaveValue(switchedText);
    await user.click(amount);
    await user.keyboard(`{End}${'{Backspace}'.repeat(backspaceCount)}`);
    expect(amount).toHaveValue('1,500');

    // act
    await user.click(screen.getByRole('button', { name: 'Add expense' }));

    // assert
    await waitFor(() => {
      expect(requestBody).toMatchObject({ source_amount: sourceAmount, source_currency: 'JPY' });
    });
  },
);

test('asks for whole yen with a yen example', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[{ ...euroCard, currency: 'JPY' }]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  expect(await screen.findByText('Enter the amount, like 42')).toBeInTheDocument();
});

test('shows the amount in the base currency at the account rate', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));

  // act
  await user.type(screen.getByLabelText('Amount'), '42.80');

  // assert
  expect(screen.getByLabelText('Amount')).toHaveAccessibleDescription('≈ $47.08 · rate 0.9091');
});

test('asks for the category, the location and the seller’s currency before sending', async () => {
  // arrange
  let isRequestSent = false;
  server.use(
    http.post('http://localhost/api/accounting/transactions', () => {
      isRequestSent = true;
      return HttpResponse.json(expense);
    }),
  );
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText('Amount'), '42.80');
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('switch', { name: 'Different currency' }));
  await user.type(screen.getByLabelText('Original amount'), '125.50');

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('button', { name: /^Category/ })).toHaveAccessibleDescription(
      'Choose a category',
    );
  });
  expect(screen.getByRole('button', { name: /^Location/ })).toHaveAccessibleDescription(
    'Choose a location',
  );
  expect(screen.getByRole('combobox', { name: 'Seller’s currency' })).toHaveAccessibleDescription(
    'Choose the seller’s currency',
  );
  expect(screen.getByLabelText('Original amount')).toBeValid();
  expect(isRequestSent).toBe(false);
});

test('lists the categories with their category type', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );

  // act
  await user.click(screen.getByRole('button', { name: /^Category/ }));

  // assert
  expect(screen.getByRole('button', { name: 'Groceries Everyday' })).toBeInTheDocument();
});

test('lists the income sources with their description', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="INCOME"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={undefined}
      incomeSources={[{ ...salary, description: 'Monthly retainer' }]}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );

  // act
  await user.click(screen.getByRole('button', { name: /^Source/ }));

  // assert
  expect(screen.getByRole('button', { name: 'Salary Monthly retainer' })).toBeInTheDocument();
});

test('shows a field error of the backend at its field', async () => {
  // arrange
  server.use(
    http.post('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json(
        { detail: [{ loc: ['body', 'location_id'], msg: 'Input should be a valid UUID' }] },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText('Amount'), '42.80');
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^Category/ }));
  await user.click(screen.getByRole('button', { name: /^Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^Location/ }));
  await user.click(screen.getByRole('button', { name: /^Central market/ }));

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  await screen.findByText('Input should be a valid UUID');
  expect(screen.getByRole('button', { name: /^Location/ })).toHaveAccessibleDescription(
    'Input should be a valid UUID',
  );
});

test('shows a backend error of the seller’s amount at the amount when another currency is not ticked', async () => {
  // arrange
  server.use(
    http.post('http://localhost/api/accounting/transactions', () =>
      HttpResponse.json(
        {
          detail: [
            { loc: ['body', 'destination_amount'], msg: 'Decimal input should be positive' },
          ],
        },
        { status: 422 },
      ),
    ),
  );
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText('Amount'), '42.80');
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^Category/ }));
  await user.click(screen.getByRole('button', { name: /^Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^Location/ }));
  await user.click(screen.getByRole('button', { name: /^Central market/ }));

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  await waitFor(() => {
    expect(screen.getByLabelText('Amount')).toHaveAccessibleDescription(
      'Decimal input should be positive',
    );
  });
});

test.each([
  {
    paidWith: 'the account currency',
    paidAmount: null,
    source: { source_amount: '3200.00', source_currency: 'EUR' },
  },
  {
    paidWith: 'another currency',
    paidAmount: '9500',
    source: { source_amount: '9500.00', source_currency: 'GEL' },
  },
])(
  'sends an income paid in $paidWith with its base currency amount for the month before the date',
  async ({ paidAmount, source }) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({ ...expense, transaction_type: 'INCOME', location: null });
      }),
    );
    const onClose = vi.fn<() => void>();
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType="INCOME"
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[euroCard]}
        categories={undefined}
        incomeSources={[salary]}
        locations={undefined}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={onClose}
      />,
    );
    await user.type(screen.getByLabelText('Amount received'), '3200.00');
    await user.click(screen.getByRole('button', { name: /^Source/ }));
    await user.click(screen.getByRole('button', { name: /^Salary/ }));
    await user.click(screen.getByRole('button', { name: /^To/ }));
    await user.click(screen.getByRole('button', { name: /^Euro card/ }));
    if (paidAmount !== null) {
      await user.click(screen.getByRole('switch', { name: 'Different currency' }));
      await user.click(screen.getByRole('button', { name: 'Calculate original amount' }));
      await user.type(screen.getByLabelText('Calculation'), `${paidAmount}/2*2`);
      await user.keyboard('{Enter}');
      await user.selectOptions(screen.getByRole('combobox', { name: 'Paid currency' }), 'GEL');
    }
    const baseAmount = screen.getByRole('textbox', { name: 'In USD' });
    expect(baseAmount).not.toHaveAccessibleDescription();
    await user.click(screen.getByRole('button', { name: 'Calculate amount in USD' }));
    await user.type(screen.getByLabelText('Calculation'), '3000+491.2');
    await user.keyboard('{Enter}');
    expect(baseAmount).toHaveAccessibleDescription('rate 0.9166');

    // act
    await user.click(screen.getByRole('button', { name: 'Add income' }));

    // assert
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(requestBody).toEqual({
      from_account_id: salary.id,
      to_account_id: euroCard.id,
      ...source,
      destination_amount: '3200.00',
      destination_currency: 'EUR',
      base_currency_amount: '3491.20',
      income_period: '2026-09-01',
      transaction_date: '2026-10-20',
      comment: null,
    });
  },
);

test.each([
  { account: dollarCash, paidCurrency: null, isBaseCurrencyAmountAsked: false },
  { account: euroCard, paidCurrency: 'USD', isBaseCurrencyAmountAsked: false },
  { account: euroCard, paidCurrency: 'GEL', isBaseCurrencyAmountAsked: true },
  { account: euroCard, paidCurrency: null, isBaseCurrencyAmountAsked: true },
])(
  'asks for the base currency amount of an income to $account.currency paid in $paidCurrency only when neither currency is the base one',
  async ({ account, paidCurrency, isBaseCurrencyAmountAsked }) => {
    // arrange
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType="INCOME"
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={[...currencies, { key: 'USD', label: 'US dollar' }]}
        moneyAccounts={[account]}
        categories={undefined}
        incomeSources={[salary]}
        locations={undefined}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: /^To/ }));
    await user.click(screen.getByRole('button', { name: new RegExp(`^${account.name}`) }));

    // act
    if (paidCurrency !== null) {
      await user.click(screen.getByRole('switch', { name: 'Different currency' }));
      await user.selectOptions(
        screen.getByRole('combobox', { name: 'Paid currency' }),
        paidCurrency,
      );
    }

    // assert
    expect(screen.queryByLabelText('In USD') !== null).toBe(isBaseCurrencyAmountAsked);
  },
);

test('shows the base currency amount of an income right under the amount received', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="INCOME"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={undefined}
      incomeSources={[salary]}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^To/ }));

  // act
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));

  // assert
  const baseCurrencyAmount = screen.getByLabelText('In USD');
  expect(
    screen.getByLabelText('Amount received').compareDocumentPosition(baseCurrencyAmount) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    baseCurrencyAmount.compareDocumentPosition(
      screen.getByRole('switch', { name: 'Different currency' }),
    ) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

test('keeps the month of an income on the month before the date until a month is picked', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="INCOME"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={undefined}
      incomeSources={[salary]}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.clear(screen.getByLabelText('Date'));
  await user.type(screen.getByLabelText('Date'), '05.08.2026');
  expect(screen.getByLabelText('For month')).toHaveDisplayValue('July 2026');
  await user.selectOptions(screen.getByLabelText('For month'), 'June 2026');

  // act
  await user.clear(screen.getByLabelText('Date'));
  await user.type(screen.getByLabelText('Date'), '20.10.2026');

  // assert
  expect(screen.getByLabelText('For month')).toHaveDisplayValue('June 2026');
});

test('shows the exchange rate of a transfer with the dearer currency on the left and follows a currency change', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="TRANSFER"
      mode={{ kind: 'create', typeChoice: { transactionTypes, onTypeChange: vi.fn() } }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[gelSavings, dollarCash, euroCard]}
      categories={undefined}
      incomeSources={undefined}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.type(screen.getByLabelText('Amount sent'), '119120.9');
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Lari savings/ }));
  await user.click(screen.getByRole('button', { name: /^To/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  const received = screen.getByRole('textbox', { name: 'Amount received' });
  await user.type(received, '1000');
  expect(received).toHaveAccessibleDescription('1 EUR = 119.1209 GEL');

  // act
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Cash/ }));

  // assert
  expect(received).toHaveAccessibleDescription('1 EUR = 119.1209 USD');
});

test.each([
  { account: euroSavings, receivedAmount: null, destinationAmount: null },
  { account: dollarCash, receivedAmount: null, destinationAmount: null },
  { account: gelSavings, receivedAmount: '1455', destinationAmount: '1455.00' },
])(
  'sends a transfer to a $account.currency account with the amount received only when it is asked',
  async ({ account, receivedAmount, destinationAmount }) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json({ ...expense, transaction_type: 'TRANSFER', location: null });
      }),
    );
    const onClose = vi.fn<() => void>();
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType="TRANSFER"
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[euroCard, account]}
        categories={undefined}
        incomeSources={undefined}
        locations={undefined}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={onClose}
      />,
    );
    await user.type(screen.getByLabelText('Amount sent'), '500');
    await user.click(screen.getByRole('button', { name: /^From/ }));
    await user.click(screen.getByRole('button', { name: /^Euro card/ }));
    await user.click(screen.getByRole('button', { name: /^To/ }));
    await user.click(screen.getByRole('button', { name: new RegExp(`^${account.name}`) }));
    if (receivedAmount !== null) {
      const received = screen.getByRole('textbox', { name: 'Amount received' });
      expect(received).not.toHaveAccessibleDescription();
      await user.click(screen.getByRole('button', { name: 'Calculate amount received' }));
      await user.type(screen.getByLabelText('Calculation'), `${receivedAmount}+0`);
      await user.keyboard('{Enter}');
      expect(received).toHaveAccessibleDescription('1 EUR = 2.9100 GEL');
      const sent = screen.getByRole('textbox', { name: 'Amount sent' });
      await user.clear(sent);
      await user.type(sent, '0');
      expect(received).not.toHaveAccessibleDescription();
      await user.clear(sent);
      await user.type(sent, '500');
      expect(received).toHaveAccessibleDescription('1 EUR = 2.9100 GEL');
    }

    // act
    await user.click(screen.getByRole('button', { name: 'Add transfer' }));

    // assert
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(requestBody).toEqual({
      from_account_id: euroCard.id,
      to_account_id: account.id,
      source_amount: '500.00',
      source_currency: 'EUR',
      destination_amount: destinationAmount,
      destination_currency: account.currency,
      transaction_date: '2026-10-20',
      comment: null,
    });
  },
);

test('shows the amount received immediately after the amount sent in a cross-currency transfer', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="TRANSFER"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard, gelSavings]}
      categories={undefined}
      incomeSources={undefined}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^To/ }));
  await user.click(screen.getByRole('button', { name: /^Lari savings/ }));
  await user.click(screen.getByRole('textbox', { name: 'Amount sent' }));

  // act
  await user.tab();

  // assert
  expect(screen.getByRole('button', { name: 'Calculate amount sent' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('textbox', { name: 'Amount received' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: 'Calculate amount received' })).toHaveFocus();
  await user.tab();
  expect(screen.getByRole('button', { name: /^From/ })).toHaveFocus();
});

test('lists the accounts to send to without the account sent from', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="TRANSFER"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard, gelSavings]}
      categories={undefined}
      incomeSources={undefined}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));

  // act
  await user.click(screen.getByRole('button', { name: /^To/ }));

  // assert
  expect(screen.queryByRole('button', { name: /^Euro card/ })).toBeNull();
  expect(screen.getByRole('button', { name: /^Lari savings/ })).toBeInTheDocument();
});

test('keeps a picked month of an income that matches the month before the date when the date changes', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="INCOME"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={undefined}
      incomeSources={[salary]}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.selectOptions(screen.getByLabelText('For month'), 'September 2026');

  // act
  await user.clear(screen.getByLabelText('Date'));
  await user.type(screen.getByLabelText('Date'), '03.11.2026');

  // assert
  expect(screen.getByLabelText('For month')).toHaveDisplayValue('September 2026');
});

test.each([
  {
    transactionType: 'TRANSFER' as const,
    field: 'destination_currency',
    picker: /^To/,
    submitLabel: 'Add transfer',
  },
  {
    transactionType: 'TRANSFER' as const,
    field: 'source_currency',
    picker: /^From/,
    submitLabel: 'Add transfer',
  },
  {
    transactionType: 'INCOME' as const,
    field: 'income_period',
    picker: null,
    submitLabel: 'Add income',
  },
])(
  'shows a backend error of $field of a $transactionType where the form shows it',
  async ({ transactionType, field, picker, submitLabel }) => {
    // arrange
    server.use(
      http.post('http://localhost/api/accounting/transactions', () =>
        HttpResponse.json(
          { detail: [{ loc: ['body', field], msg: 'Input should be valid' }] },
          { status: 422 },
        ),
      ),
    );
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType={transactionType}
        mode={{
          kind: 'create',
          typeChoice: { transactionTypes, onTypeChange: vi.fn() },
        }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[euroCard, dollarCash]}
        categories={undefined}
        incomeSources={[salary]}
        locations={undefined}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={vi.fn()}
      />,
    );
    await user.type(
      screen.getByLabelText(transactionType === 'INCOME' ? 'Amount received' : 'Amount sent'),
      '100',
    );
    await user.click(screen.getByRole('button', { name: /^(From|Source)/ }));
    await user.click(
      screen.getByRole('button', { name: transactionType === 'INCOME' ? /^Salary/ : /^Euro card/ }),
    );
    await user.click(screen.getByRole('button', { name: /^To/ }));
    await user.click(screen.getByRole('button', { name: /^Cash/ }));

    // act
    await user.click(screen.getByRole('button', { name: submitLabel }));

    // assert
    await waitFor(() => {
      expect(
        picker === null
          ? screen.getByLabelText('For month')
          : screen.getByRole('button', { name: picker }),
      ).toHaveAccessibleDescription('Input should be valid');
    });
  },
);

test('leaves out the base currency estimate of an income paid in another currency', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="INCOME"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={undefined}
      incomeSources={[salary]}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^To/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.type(screen.getByLabelText('Amount received'), '42.80');
  expect(screen.getByLabelText('Amount received')).toHaveAccessibleDescription(
    '≈ $47.08 · rate 0.9091',
  );

  // act
  await user.click(screen.getByRole('switch', { name: 'Different currency' }));

  // assert
  expect(screen.getByLabelText('Amount received')).toHaveAccessibleDescription('');
});

test.each([
  { typed: '42a', shown: '42' },
  { typed: '12345678901234', shown: '1,234,567,890,123' },
  { typed: '1234567', shown: '1,234,567' },
])('shows the typed amount $typed as $shown', async ({ typed, shown }) => {
  // arrange
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );

  // act
  await user.type(screen.getByLabelText('Amount'), typed);

  // assert
  expect(screen.getByLabelText('Amount')).toHaveValue(shown);
});

test('pads a grouped amount to two decimals on leaving it and sends it as a plain amount', async () => {
  // arrange
  let requestBody: unknown = null;
  server.use(
    http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
      requestBody = await request.json();
      return HttpResponse.json(expense);
    }),
  );
  const onClose = vi.fn<() => void>();
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={onClose}
    />,
  );
  await user.type(screen.getByLabelText('Amount'), '1234567');
  await user.click(screen.getByRole('button', { name: /^From/ }));
  expect(screen.getByLabelText('Amount')).toHaveValue('1,234,567.00');
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^Category/ }));
  await user.click(screen.getByRole('button', { name: /^Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^Location/ }));
  await user.click(screen.getByRole('button', { name: /^Central market/ }));

  // act
  await user.click(screen.getByRole('button', { name: 'Add expense' }));

  // assert
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
  expect(requestBody).toMatchObject({
    source_amount: '1234567.00',
    destination_amount: '1234567.00',
  });
});

test('sends an amount ending in a point when Enter is pressed in its field', async () => {
  // arrange
  let requestBody: unknown = null;
  server.use(
    http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
      requestBody = await request.json();
      return HttpResponse.json(expense);
    }),
  );
  const onClose = vi.fn<() => void>();
  const user = userEvent.setup();
  render(
    <MovementForm
      transactionType="EXPENSE"
      mode={{
        kind: 'create',
        typeChoice: { transactionTypes, onTypeChange: vi.fn() },
      }}
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[groceries]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={onClose}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^From/ }));
  await user.click(screen.getByRole('button', { name: /^Euro card/ }));
  await user.click(screen.getByRole('button', { name: /^Category/ }));
  await user.click(screen.getByRole('button', { name: /^Groceries/ }));
  await user.click(screen.getByRole('button', { name: /^Location/ }));
  await user.click(screen.getByRole('button', { name: /^Central market/ }));
  await user.type(screen.getByLabelText('Amount'), '250.');

  // act
  await user.keyboard('{Enter}');

  // assert
  await waitFor(() => {
    expect(onClose).toHaveBeenCalled();
  });
  expect(requestBody).toMatchObject({ source_amount: '250.00', destination_amount: '250.00' });
});

const exchangeDifference = {
  ...groceries,
  name: 'Exchange differences',
  id: '2b4f5a1d-9c3e-4e6a-8c7d-9e0f1a2b3c77',
  kind: 'EQUITY',
} satisfies components['schemas']['Account'];

test.each([
  {
    title: 'Edit expense',
    transactionType: 'EXPENSE',
    extraAmountLabel: 'Original amount',
    equation: '1 EUR = 2.9322 GEL',
    transaction: {
      ...expense,
      transaction_date: '2026-10-18',
      comment: 'Lunch with the team',
      postings: [
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
          amount: '-42.80',
          currency: 'EUR',
          base_amount: '-47.08',
          account: euroCard,
        },
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
          amount: '125.50',
          currency: 'GEL',
          base_amount: '47.08',
          account: groceries,
        },
      ],
    },
    movement: {
      from_account_id: euroCard.id,
      to_account_id: groceries.id,
      location_id: market.id,
      source_amount: '42.80',
      source_currency: 'EUR',
      destination_amount: '125.50',
      destination_currency: 'GEL',
      transaction_date: '2026-10-18',
      comment: 'Lunch with the team',
    },
  },
  {
    title: 'Edit income',
    transactionType: 'INCOME',
    extraAmountLabel: 'Original amount',
    equation: '1 EUR = 2.7500 GEL',
    transaction: {
      ...expense,
      transaction_type: 'INCOME',
      location: null,
      base_currency_amount: '3520.00',
      income_period: '2026-08-01',
      postings: [
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
          amount: '-8800.00',
          currency: 'GEL',
          base_amount: '-3520.00',
          account: salary,
        },
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
          amount: '3200.00',
          currency: 'EUR',
          base_amount: '3520.00',
          account: euroCard,
        },
      ],
    },
    movement: {
      from_account_id: salary.id,
      to_account_id: euroCard.id,
      source_amount: '8800.00',
      source_currency: 'GEL',
      destination_amount: '3200.00',
      destination_currency: 'EUR',
      base_currency_amount: '3520.00',
      income_period: '2026-08-01',
      transaction_date: '2026-10-20',
      comment: null,
    },
  },
  {
    title: 'Edit transfer',
    transactionType: 'TRANSFER',
    extraAmountLabel: 'Amount received',
    equation: '1 EUR = 2.9100 GEL',
    transaction: {
      ...expense,
      transaction_type: 'TRANSFER',
      location: null,
      postings: [
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
          amount: '-500.00',
          currency: 'EUR',
          base_amount: '-550.00',
          account: euroCard,
        },
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
          amount: '1455.00',
          currency: 'GEL',
          base_amount: '529.09',
          account: gelSavings,
        },
        // the exchange difference posts no amount
        {
          id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a62',
          amount: '0',
          currency: 'USD',
          base_amount: '20.91',
          account: exchangeDifference,
        },
      ],
    },
    movement: {
      from_account_id: euroCard.id,
      to_account_id: gelSavings.id,
      source_amount: '500.00',
      source_currency: 'EUR',
      destination_amount: '1455.00',
      destination_currency: 'GEL',
      transaction_date: '2026-10-20',
      comment: null,
    },
  },
] satisfies {
  title: string;
  transactionType: MovementTransactionType;
  extraAmountLabel: string;
  equation: string;
  transaction: components['schemas']['Transaction'];
  movement: components['schemas']['MovementRequest'];
}[])(
  'starts $title with the values of the transaction and saves them unchanged',
  async ({ title, transactionType, extraAmountLabel, equation, transaction, movement }) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.put(
        `http://localhost/api/accounting/transactions/${transaction.id}`,
        async ({ request }) => {
          requestBody = await request.json();
          return HttpResponse.json(transaction);
        },
      ),
    );
    const onClose = vi.fn<() => void>();
    const user = userEvent.setup();
    render(
      <MovementForm
        mode={{ kind: 'edit', transaction }}
        transactionType={transactionType}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[euroCard, gelSavings]}
        categories={[groceries]}
        incomeSources={[salary]}
        locations={[market]}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={onClose}
      />,
    );
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: extraAmountLabel })).toHaveAccessibleDescription(
      equation,
    );
    if (transactionType !== 'TRANSFER') {
      expect(screen.getByRole('switch', { name: 'Different currency' })).toBeChecked();
      expect(screen.getByLabelText('Original amount')).toHaveValue(
        transactionType === 'EXPENSE' ? '125.50' : '8,800.00',
      );
    }

    // act
    const amountLabel =
      transactionType === 'INCOME'
        ? 'amount received'
        : transactionType === 'TRANSFER'
          ? 'amount sent'
          : 'amount';
    await user.click(screen.getByRole('button', { name: `Calculate ${amountLabel}` }));
    await user.type(screen.getByLabelText('Calculation'), '+0');
    await user.keyboard('{Enter}');
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    // assert
    await waitFor(() => {
      expect(onClose).toHaveBeenCalled();
    });
    expect(requestBody).toEqual(movement);
  },
);

test('saves an edited expense whose account, category and location are not among the choices', async () => {
  // arrange
  let requestBody: unknown = null;
  const transaction = {
    ...expense,
    postings: [
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
        amount: '-42.80',
        currency: 'EUR',
        base_amount: '-47.08',
        account: euroCard,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
        amount: '42.80',
        currency: 'EUR',
        base_amount: '47.08',
        account: groceries,
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.put(
      `http://localhost/api/accounting/transactions/${transaction.id}`,
      async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(transaction);
      },
    ),
  );
  const user = userEvent.setup();
  render(
    <MovementForm
      mode={{ kind: 'edit', transaction }}
      transactionType="EXPENSE"
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[gelSavings]}
      categories={[]}
      incomeSources={[]}
      locations={[]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole('button', { name: /^From.*Euro card/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Category.*Groceries/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Location.*Central market/ })).toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  await waitFor(() => {
    expect(requestBody).toEqual({
      from_account_id: euroCard.id,
      to_account_id: groceries.id,
      location_id: market.id,
      source_amount: '42.80',
      source_currency: 'EUR',
      destination_amount: '42.80',
      destination_currency: 'EUR',
      transaction_date: '2026-10-20',
      comment: null,
    });
  });
});

test('asks for a category before saving an edited expense whose category is deleted', async () => {
  // arrange
  let isRequestSent = false;
  const transaction = {
    ...expense,
    postings: [
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
        amount: '-42.80',
        currency: 'EUR',
        base_amount: '-47.08',
        account: euroCard,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
        amount: '42.80',
        currency: 'EUR',
        base_amount: '47.08',
        account: { ...groceries, status: 'DELETED' },
      },
    ],
  } satisfies components['schemas']['Transaction'];
  server.use(
    http.put(`http://localhost/api/accounting/transactions/${transaction.id}`, () => {
      isRequestSent = true;
      return HttpResponse.json(transaction);
    }),
  );
  const user = userEvent.setup();
  render(
    <MovementForm
      mode={{ kind: 'edit', transaction }}
      transactionType="EXPENSE"
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard]}
      categories={[]}
      incomeSources={[]}
      locations={[market]}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await screen.findByRole('button', { name: /^Category/ })).toHaveAccessibleDescription(
    'Choose a category',
  );
  expect(isRequestSent).toBe(false);
});

test('leaves the amount received empty when an edited transfer into the base currency moves to another currency', async () => {
  // arrange
  const transaction = {
    ...expense,
    transaction_type: 'TRANSFER',
    location: null,
    postings: [
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
        amount: '-500.00',
        currency: 'EUR',
        base_amount: '-550.00',
        account: euroCard,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
        amount: '550.00',
        currency: 'USD',
        base_amount: '550.00',
        account: dollarCash,
      },
    ],
  } satisfies components['schemas']['Transaction'];
  const user = userEvent.setup();
  render(
    <MovementForm
      mode={{ kind: 'edit', transaction }}
      transactionType="TRANSFER"
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[euroCard, dollarCash, gelSavings]}
      categories={undefined}
      incomeSources={undefined}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  expect(screen.queryByLabelText('Amount received')).not.toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: /^To/ }));
  await user.click(screen.getByRole('button', { name: /^Lari savings/ }));

  // assert
  expect(screen.getByLabelText('Amount received')).toHaveValue('');
  expect(screen.getByLabelText('Amount sent')).toHaveValue('500.00');
});

test('lists both accounts of an edited transfer on either side when the choices lack them', async () => {
  // arrange
  const transaction = {
    ...expense,
    transaction_type: 'TRANSFER',
    location: null,
    postings: [
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a60',
        amount: '-500.00',
        currency: 'EUR',
        base_amount: '-550.00',
        account: euroCard,
      },
      {
        id: '3e4f5a6b-7c8d-4e9f-8a0b-1c2d3e4f5a61',
        amount: '500.00',
        currency: 'EUR',
        base_amount: '550.00',
        account: euroSavings,
      },
    ],
  } satisfies components['schemas']['Transaction'];
  const user = userEvent.setup();
  render(
    <MovementForm
      mode={{ kind: 'edit', transaction }}
      transactionType="TRANSFER"
      optionChoices={optionChoices}
      currencies={currencies}
      moneyAccounts={[dollarCash]}
      categories={undefined}
      incomeSources={undefined}
      locations={undefined}
      baseCurrency="USD"
      currencyMinorUnits={currencyMinorUnits}
      relatedQueryKeys={[]}
      renderCategoryForm={() => null}
      renderIncomeSourceForm={() => null}
      renderMoneyAccountForm={() => null}
      renderLocationForm={() => null}
      onClose={vi.fn()}
    />,
  );
  await user.click(screen.getByRole('button', { name: /^To/ }));
  await user.click(screen.getByRole('button', { name: /^Cash/ }));

  // act
  await user.click(screen.getByRole('button', { name: /^From/ }));

  // assert
  expect(screen.getByRole('button', { name: /^Euro savings/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^Euro card/ })).toBeInTheDocument();
});

test.each(['EXPENSE', 'INCOME'] as const)(
  'toggles the original amount with the keyboard and submits %s in the account currency when off',
  async (transactionType) => {
    // arrange
    let requestBody: unknown = null;
    server.use(
      http.post('http://localhost/api/accounting/transactions', async ({ request }) => {
        requestBody = await request.json();
        return HttpResponse.json(expense);
      }),
    );
    const user = userEvent.setup();
    render(
      <MovementForm
        transactionType={transactionType}
        mode={{ kind: 'create', typeChoice: { transactionTypes, onTypeChange: vi.fn() } }}
        optionChoices={optionChoices}
        currencies={currencies}
        moneyAccounts={[dollarCash]}
        categories={[groceries]}
        incomeSources={[salary]}
        locations={[market]}
        baseCurrency="USD"
        currencyMinorUnits={currencyMinorUnits}
        relatedQueryKeys={[]}
        renderCategoryForm={() => null}
        renderIncomeSourceForm={() => null}
        renderMoneyAccountForm={() => null}
        renderLocationForm={() => null}
        onClose={vi.fn()}
      />,
    );
    const isIncome = transactionType === 'INCOME';
    await user.type(screen.getByLabelText(isIncome ? 'Amount received' : 'Amount'), '50');
    await user.click(screen.getByRole('button', { name: isIncome ? /^Source/ : /^From/ }));
    await user.click(screen.getByRole('button', { name: isIncome ? /^Salary/ : /^Cash/ }));
    await user.click(screen.getByRole('button', { name: isIncome ? /^To/ : /^Category/ }));
    await user.click(screen.getByRole('button', { name: isIncome ? /^Cash/ : /^Groceries/ }));
    if (!isIncome) {
      await user.click(screen.getByRole('button', { name: /^Location/ }));
      await user.click(screen.getByRole('button', { name: /^Central market/ }));
    }
    const toggle = screen.getByRole('switch', { name: 'Different currency' });
    expect(toggle).not.toBeChecked();
    expect(screen.queryByLabelText('Original amount')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('In USD')).not.toBeInTheDocument();

    // act
    await user.click(toggle);
    await user.type(screen.getByLabelText('Original amount'), '42');
    await user.selectOptions(
      screen.getByRole('combobox', { name: isIncome ? 'Paid currency' : 'Seller’s currency' }),
      'EUR',
    );
    expect(screen.getByRole('textbox', { name: 'Original amount' })).toHaveAccessibleDescription(
      '1 EUR = 1.1905 USD',
    );
    expect(
      toggle.compareDocumentPosition(screen.getByLabelText('Original amount')) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen
        .getByLabelText('Original amount')
        .compareDocumentPosition(
          screen.getByRole('button', { name: isIncome ? /^Source/ : /^From/ }),
        ) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await user.click(toggle);
    await user.keyboard(' ');
    expect(toggle).toBeChecked();
    expect(screen.getByLabelText('Original amount')).toHaveValue('42.00');
    await user.keyboard(' ');
    expect(toggle).not.toBeChecked();
    expect(screen.queryByLabelText('Original amount')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: isIncome ? 'Add income' : 'Add expense' }));

    // assert
    await waitFor(() => {
      expect(requestBody).toMatchObject({
        source_amount: '50.00',
        source_currency: 'USD',
        destination_amount: '50.00',
        destination_currency: 'USD',
      });
    });
  },
);
