import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { defaultMoneyTypeId, server } from '@/test/setup';

import { MoneyAccountForm } from './money-account-form';

const wallet = {
  name: 'Wallet',
  id: '7f0c2f4e-8c1a-4b9e-9d1f-0e6a3c2b1a03',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'ASSET',
  balance: '0',
  currency: 'USD',
  color: '#4D8FBF',
  base_currency_rate: '1',
  status: 'ACTIVE',
  base_currency_balance: '0',
} satisfies components['schemas']['Account'];

const creditCard = {
  ...wallet,
  name: 'Credit card',
  id: '8c1a7f0c-2f4e-4b9e-9d1f-0e6a3c2b1a04',
  kind: 'ASSET',
  color: '#2E8C7A',
} satisfies components['schemas']['Account'];

const travelCard = {
  ...wallet,
  name: 'Travel card',
  id: '2f4e8c1a-7f0c-4b9e-9d1f-0e6a3c2b1a05',
  color: '#5B6CD9',
} satisfies components['schemas']['Account'];

const cashType = { id: defaultMoneyTypeId, name: 'Cash', kind: 'MONEY_ACCOUNT', is_default: true };
const cardType = {
  id: '10000000-0000-4000-8000-000000000003',
  name: 'Cards',
  kind: 'MONEY_ACCOUNT',
  is_default: false,
};

const currencies = [
  { key: 'USD', label: 'US Dollar' },
  { key: 'EUR', label: 'Euro' },
];

test.each([
  { classification: cashType, currency: 'USD' },
  { classification: cardType, currency: 'EUR' },
])(
  'creates an account in $currency with the chosen $classification.name type',
  async ({ classification, currency }) => {
    // arrange
    let createdAccount: unknown = null;
    const requestedColorKinds: string[][] = [];
    const onCreated = vi.fn();
    server.use(
      http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
        HttpResponse.json([cashType, cardType]),
      ),
      http.get('http://localhost/api/accounting/accounts', ({ request }) => {
        const searchParams = new URL(request.url).searchParams;
        if (!searchParams.has('search_term')) {
          requestedColorKinds.push(searchParams.getAll('kinds'));
        }
        return HttpResponse.json({
          items: [wallet, creditCard],
          total: 2,
          page: 1,
          size: 100,
          pages: 1,
        } satisfies components['schemas']['Page_Account_']);
      }),
      http.post('http://localhost/api/accounting/accounts', async ({ request }) => {
        createdAccount = await request.json();
        return HttpResponse.json(travelCard satisfies components['schemas']['Account'], {
          status: 201,
        });
      }),
    );
    const user = userEvent.setup();
    render(
      <MoneyAccountForm
        mode={{ kind: 'create', name: 'Travel card', onCreated }}
        currencies={currencies}
        baseCurrency="USD"
        onBack={vi.fn()}
      />,
    );
    await screen.findByText('Dimmed colors are used by other accounts.');
    await user.click(await screen.findByRole('button', { name: /^Type / }));
    await user.click(screen.getByRole('button', { name: classification.name }));
    await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), currency);
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
    });

    // act
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    // assert
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(travelCard.id);
    });
    expect(new Set(requestedColorKinds.map((kinds) => kinds.join()))).toEqual(new Set(['ASSET']));
    expect(createdAccount).toEqual({
      name: 'Travel card',
      description: null,
      kind: 'ASSET',
      classification_id: classification.id,
      currency,
      color: '#5B6CD9',
    });
  },
);

test('starts in the base currency and shows the sole type', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [],
        total: 0,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(
    <MoneyAccountForm
      mode={{ kind: 'create', name: 'Travel card', onCreated: vi.fn() }}
      currencies={currencies}
      baseCurrency="EUR"
      onBack={vi.fn()}
    />,
  );

  // assert
  expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('EUR');
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
  });
  expect(screen.getByRole('button', { name: 'Type Standard' })).toBeInTheDocument();
});

test('edits the name, color and description of an account and keeps its kind and currency', async () => {
  // arrange
  let updatedAccount: unknown = null;
  let updatePath = '';
  const onSaved = vi.fn();
  const euroWallet = { ...wallet, currency: 'EUR', description: 'Cash at home' };
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [euroWallet, creditCard],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.put('http://localhost/api/accounting/accounts/:accountId', async ({ request }) => {
      updatePath = new URL(request.url).pathname;
      updatedAccount = await request.json();
      return HttpResponse.json({ ...euroWallet, name: 'Pocket' });
    }),
  );
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'edit', account: euroWallet, relatedQueryKeys: [], onSaved }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  await screen.findByText('Dimmed colors are used by other accounts.');
  const nameField = screen.getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Pocket');
  await user.click(screen.getByRole('radio', { name: 'Indigo' }));
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  await vi.waitFor(() => {
    expect(onSaved).toHaveBeenCalled();
  });
  expect(screen.getByRole('heading', { name: 'Edit account' })).toBeInTheDocument();
  expect(screen.getByText('EUR', { exact: true })).toBeInTheDocument();
  expect(screen.queryByRole('combobox', { name: 'Currency' })).not.toBeInTheDocument();
  expect(screen.getByRole('radio', { name: 'Blue' })).toBeEnabled();
  expect(screen.getByRole('radio', { name: 'Teal' })).toBeDisabled();
  expect(updatePath).toBe(`/api/accounting/accounts/${wallet.id}`);
  expect(updatedAccount).toEqual({
    name: 'Pocket',
    description: 'Cash at home',
    color: '#5B6CD9',
    classification_id: defaultMoneyTypeId,
  });
});

test('starts the edit with the color of the account and shows a taken name at the name field', async () => {
  // arrange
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
    http.put('http://localhost/api/accounting/accounts/:accountId', () =>
      HttpResponse.json(
        { error_code: 'NAME_ALREADY_EXISTS', message: 'An account with this name already exists' },
        { status: 409 },
      ),
    ),
  );
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'edit', account: wallet, relatedQueryKeys: [], onSaved: vi.fn() }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  await screen.findByText('Dimmed colors are used by other accounts.');
  expect(screen.getByRole('radio', { name: 'Blue' })).toBeChecked();
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await screen.findByText('An account with this name already exists')).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute('aria-invalid', 'true');
});

test.each([
  { case: 'shares its color with another account', color: '#4D8FBF' },
  { case: 'has no color', color: null },
])('keeps the color of an account that $case when only its name changes', async ({ color }) => {
  // arrange
  let updatedAccount: unknown = null;
  const onSaved = vi.fn();
  const account = { ...wallet, color };
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [account, { ...creditCard, color: '#4D8FBF' }],
        total: 2,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.put('http://localhost/api/accounting/accounts/:accountId', async ({ request }) => {
      updatedAccount = await request.json();
      return HttpResponse.json({ ...account, name: 'Pocket' });
    }),
  );
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'edit', account, relatedQueryKeys: [], onSaved }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  await screen.findByText('Dimmed colors are used by other accounts.');
  const nameField = screen.getByRole('textbox', { name: 'Name' });
  await user.clear(nameField);
  await user.type(nameField, 'Pocket');
  // switching away and back shows the own color stays selectable
  await user.click(screen.getByRole('radio', { name: 'Indigo' }));
  await user.click(screen.getByRole('radio', { name: 'Blue' }));
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  await vi.waitFor(() => {
    expect(onSaved).toHaveBeenCalled();
  });
  expect(screen.getByRole('radio', { name: 'Blue' })).toBeEnabled();
  expect(updatedAccount).toEqual({
    name: 'Pocket',
    description: null,
    color: '#4D8FBF',
    classification_id: defaultMoneyTypeId,
  });
});

test('counts an account without a color as using the first color', async () => {
  // arrange
  let createdAccount: unknown = null;
  const onCreated = vi.fn();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [{ ...wallet, color: null }],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
    http.post('http://localhost/api/accounting/accounts', async ({ request }) => {
      createdAccount = await request.json();
      return HttpResponse.json(creditCard, { status: 201 });
    }),
  );
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'create', name: 'Credit card', onCreated }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  await screen.findByText('Dimmed colors are used by other accounts.');
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Create account' }));

  // assert
  await vi.waitFor(() => {
    expect(onCreated).toHaveBeenCalledWith(creditCard.id);
  });
  expect(screen.getByRole('radio', { name: 'Blue' })).toBeDisabled();
  expect(createdAccount).toEqual({
    name: 'Credit card',
    description: null,
    kind: 'ASSET',
    classification_id: defaultMoneyTypeId,
    currency: 'USD',
    color: '#2E8C7A',
  });
});

test('takes a money account name only within the chosen type', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/classifications/MONEY_ACCOUNT', () =>
      HttpResponse.json([cashType, cardType]),
    ),
    http.get('http://localhost/api/accounting/accounts', () => {
      const items = [{ ...wallet, classification_id: cardType.id }];
      return HttpResponse.json({
        items,
        total: items.length,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']);
    }),
  );
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'create', name: '', onCreated: vi.fn() }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  const type = await screen.findByRole('button', { name: /^Type / });
  const name = screen.getByRole('textbox', { name: 'Name' });
  await user.type(name, 'Wallet');
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
  });

  // act
  await user.click(type);
  await user.click(screen.getByRole('button', { name: cardType.name }));

  // assert
  await vi.waitFor(() => {
    expect(name).toHaveAccessibleDescription('An active account already has this name');
  });
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
});

test('checks a new account name while the user types it', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const searchParams = new URL(request.url).searchParams;
      const accounts = [{ ...wallet, classification_id: defaultMoneyTypeId }, creditCard];
      const items =
        searchParams.get('search_term') === null
          ? accounts
          : accounts.filter(
              (account) =>
                searchParams.getAll('kinds').includes(account.kind) &&
                account.name.toLowerCase().includes(searchParams.get('search_term') ?? ''),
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
  const user = userEvent.setup();
  render(
    <MoneyAccountForm
      mode={{ kind: 'create', name: '', onCreated: vi.fn() }}
      currencies={currencies}
      baseCurrency="USD"
      onBack={vi.fn()}
    />,
  );
  const name = screen.getByRole('textbox', { name: 'Name' });

  // act
  await user.type(name, 'Wallet');

  // assert
  await vi.waitFor(() => {
    expect(name).toHaveAccessibleDescription('An active account already has this name');
  });
  expect(screen.getByRole('button', { name: 'Create account' })).toBeDisabled();
});

test.each(['create', 'edit'] as const)(
  'manages types from the account $kind form and keeps its draft',
  async (kind) => {
    // arrange
    const newType = { ...cardType, name: 'Travel' };
    const path = 'http://localhost/api/accounting/classifications/MONEY_ACCOUNT';
    let classifications = [cashType];
    let createdAccount: unknown;
    server.use(
      http.get(path, () => HttpResponse.json(classifications)),
      http.post(path, () => {
        classifications = [cashType, newType];
        return HttpResponse.json(newType, { status: 201 });
      }),
      http.put(path + '/' + newType.id, () => {
        const renamedType = { ...newType, name: 'Travel updated' };
        classifications = [cashType, renamedType];
        return HttpResponse.json(renamedType);
      }),
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 1 }),
      ),
      http[kind === 'create' ? 'post' : 'put'](
        'http://localhost/api/accounting/accounts/:accountId?',
        async ({ request }) => {
          createdAccount = await request.json();
          return HttpResponse.json(travelCard, { status: 201 });
        },
      ),
    );
    const user = userEvent.setup();
    render(
      <MoneyAccountForm
        mode={
          kind === 'create'
            ? { kind, name: '', onCreated: vi.fn() }
            : {
                kind,
                account: { ...wallet, currency: 'EUR', classification_id: cashType.id },
                relatedQueryKeys: [],
                onSaved: vi.fn(),
              }
        }
        currencies={currencies}
        baseCurrency="USD"
        onBack={vi.fn()}
      />,
    );
    await user.clear(screen.getByRole('textbox', { name: 'Name' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Travel card');
    if (kind === 'create') {
      await user.selectOptions(screen.getByRole('combobox', { name: 'Currency' }), 'EUR');
    }

    await user.type(screen.getByRole('textbox', { name: /Description/ }), 'Draft description');

    // act
    await user.click(await screen.findByRole('button', { name: 'Type Cash' }));
    await user.click(screen.getByRole('button', { name: 'Manage types' }));
    await user.click(screen.getByRole('button', { name: 'New type' }));
    await user.type(screen.getByRole('textbox', { name: 'Type name' }), 'Travel');
    await user.click(screen.getByRole('button', { name: 'Save type' }));
    expect(await screen.findByRole('button', { name: 'Edit Travel' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Travel' }));
    await user.clear(screen.getByRole('textbox', { name: 'Type name' }));
    await user.type(screen.getByRole('textbox', { name: 'Type name' }), 'Travel updated{Enter}');
    expect(await screen.findByRole('button', { name: 'Edit Travel updated' })).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: kind === 'create' ? 'Back to creation form' : 'Back to edit form',
      }),
    );

    // assert
    expect(screen.getByRole('textbox', { name: /Description/ })).toHaveValue('Draft description');
    expect(await screen.findByRole('button', { name: 'Type Travel updated' })).toBeInTheDocument();
    if (kind === 'create') {
      expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('EUR');
    } else {
      expect(screen.getByText('EUR', { exact: true })).toBeInTheDocument();
    }
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Travel card');
    expect(createdAccount).toBeUndefined();
    await vi.waitFor(() => {
      expect(
        screen.getByRole('button', { name: kind === 'create' ? 'Create account' : 'Save changes' }),
      ).toBeEnabled();
    });
    await user.click(
      screen.getByRole('button', { name: kind === 'create' ? 'Create account' : 'Save changes' }),
    );
    await vi.waitFor(() => {
      expect(createdAccount).toMatchObject({
        name: 'Travel card',
        classification_id: newType.id,
        ...(kind === 'create' ? { currency: 'EUR' } : {}),
      });
    });
  },
);

test.each([
  { kind: 'create', hasOtherType: true },
  { kind: 'edit', hasOtherType: true },
  { kind: 'edit', hasOtherType: false },
] as const)(
  'uses an available type after removing the selected account type ($kind, other: $hasOtherType)',
  async ({ kind, hasOtherType }) => {
    // arrange
    const otherType = { ...cardType, id: '10000000-0000-4000-8000-000000000004', name: 'Reserve' };
    const path = 'http://localhost/api/accounting/classifications/MONEY_ACCOUNT';
    let classifications = [cashType, cardType, otherType];
    let created: unknown;
    server.use(
      http.get(path, () => HttpResponse.json(classifications)),
      http.delete(path + '/' + cardType.id, () => {
        classifications = hasOtherType ? [cashType, otherType] : [cashType];
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 1 }),
      ),
      http[kind === 'create' ? 'post' : 'put'](
        'http://localhost/api/accounting/accounts/:accountId?',
        async ({ request }) => {
          created = await request.json();
          return HttpResponse.json(travelCard, { status: 201 });
        },
      ),
    );
    const user = userEvent.setup();
    render(
      <MoneyAccountForm
        mode={
          kind === 'create'
            ? { kind, name: 'Travel card', onCreated: vi.fn() }
            : {
                kind,
                account: { ...wallet, name: 'Travel card', classification_id: cardType.id },
                relatedQueryKeys: [],
                onSaved: vi.fn(),
              }
        }
        currencies={currencies}
        baseCurrency="USD"
        onBack={vi.fn()}
      />,
    );
    if (kind === 'create') {
      await user.click(await screen.findByRole('button', { name: 'Type ' + cashType.name }));
      await user.click(screen.getByRole('button', { name: cardType.name }));
    } else {
      await screen.findByRole('button', { name: 'Type ' + cardType.name });
    }

    // act
    await user.click(screen.getByRole('button', { name: 'Type ' + cardType.name }));
    await user.click(screen.getByRole('button', { name: 'Manage types' }));
    await user.click(await screen.findByRole('button', { name: 'Delete ' + cardType.name }));
    await user.click(screen.getByRole('button', { name: 'Remove type' }));
    await user.click(
      await screen.findByRole('button', {
        name: kind === 'create' ? 'Back to creation form' : 'Back to edit form',
      }),
    );

    // assert
    expect(screen.getByRole('button', { name: 'Type ' + cashType.name })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Travel card');
    const submit = screen.getByRole('button', {
      name: kind === 'create' ? 'Create account' : 'Save changes',
    });
    await vi.waitFor(() => {
      expect(submit).toBeEnabled();
    });
    await user.click(submit);
    await vi.waitFor(() => {
      expect(created).toMatchObject({ name: 'Travel card', classification_id: cashType.id });
    });
  },
);
