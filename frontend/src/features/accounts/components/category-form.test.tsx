import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, expect, test, vi } from 'vitest';

import { Sheet } from '@/components/sheet/sheet';
import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { CategoryForm } from './category-form';

const groceries = {
  name: 'Groceries',
  id: '3c2b1a04-8c1a-4b9e-9d1f-0e6a7f0c2f4e',
  user_id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  kind: 'EXPENSE',
  balance: '0',
  currency: null,
  color: null,
  base_currency_rate: '0',
  status: 'ACTIVE',
  base_currency_balance: '0',
} satisfies components['schemas']['Account'];

const coffee = {
  ...groceries,
  name: 'Coffee shops',
  id: '8c1a3c2b-1a04-4b9e-9d1f-0e6a7f0c2f4f',
} satisfies components['schemas']['Account'];

const categoryPurposes = [
  { key: 'PERSONAL', label: 'Personal' },
  { key: 'INCOME_COST', label: 'Income costs' },
];

const variableType = {
  id: '10000000-0000-4000-8000-000000000011',
  name: 'Variable',
  kind: 'EXPENSE_CATEGORY',
  is_default: true,
};
const fixedType = {
  id: '10000000-0000-4000-8000-000000000012',
  name: 'Fixed',
  kind: 'EXPENSE_CATEGORY',
  is_default: false,
};
const periodicType = {
  id: '10000000-0000-4000-8000-000000000013',
  name: 'Periodic',
  kind: 'EXPENSE_CATEGORY',
  is_default: false,
};

beforeEach(() => {
  server.use(
    http.get('http://localhost/api/accounting/classifications/EXPENSE_CATEGORY', () =>
      HttpResponse.json([variableType, fixedType, periodicType]),
    ),
  );
});

test.each([variableType, fixedType, periodicType])(
  'creates a category with its $name type',
  async ({ id, name }) => {
    // arrange
    let createdCategory: unknown = null;
    const onCreated = vi.fn();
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
      http.post('http://localhost/api/accounting/accounts', async ({ request }) => {
        createdCategory = await request.json();
        return HttpResponse.json(coffee satisfies components['schemas']['Account'], {
          status: 201,
        });
      }),
    );
    const user = userEvent.setup();
    render(
      <CategoryForm
        mode={{ kind: 'create', name: 'Coffee shops', onCreated }}
        categoryPurposes={categoryPurposes}
        onBack={vi.fn()}
      />,
    );
    await user.click(await screen.findByRole('button', { name: /^Type / }));
    await user.click(screen.getByRole('button', { name }));
    await vi.waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create category' })).toBeEnabled();
    });

    // act
    await user.click(screen.getByRole('button', { name: 'Create category' }));

    // assert
    await vi.waitFor(() => {
      expect(onCreated).toHaveBeenCalledWith(coffee.id);
    });
    expect(createdCategory).toEqual({
      name: 'Coffee shops',
      description: null,
      kind: 'EXPENSE',
      classification_id: id,
      category_purpose: 'PERSONAL',
    });
  },
);

test('saves the changed name, type and description of an edited category', async () => {
  // arrange
  let updatedCategory: unknown = null;
  const onSaved = vi.fn();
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
    http.put(`http://localhost/api/accounting/accounts/${groceries.id}`, async ({ request }) => {
      updatedCategory = await request.json();
      return HttpResponse.json(groceries satisfies components['schemas']['Account']);
    }),
  );
  const user = userEvent.setup();
  render(
    <CategoryForm
      mode={{
        kind: 'edit',
        category: { ...groceries, description: 'Supermarkets' },
        relatedQueryKeys: [],
        onSaved,
      }}
      categoryPurposes={categoryPurposes}
      onBack={vi.fn()}
    />,
  );
  const name = screen.getByRole('textbox', { name: 'Name' });
  const description = screen.getByRole('textbox', { name: /Description/ });
  expect(screen.getByRole('form', { name: 'Edit category' })).toBeInTheDocument();
  expect(name).toHaveValue('Groceries');
  expect(description).toHaveValue('Supermarkets');
  expect(await screen.findByRole('button', { name: 'Type Variable' })).toBeInTheDocument();
  await user.clear(name);
  await user.type(name, 'Food');
  await user.click(screen.getByRole('button', { name: 'Type Variable' }));
  await user.click(screen.getByRole('button', { name: periodicType.name }));
  await user.clear(description);
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  await vi.waitFor(() => {
    expect(onSaved).toHaveBeenCalledOnce();
  });
  expect(updatedCategory).toEqual({
    name: 'Food',
    description: null,
    classification_id: periodicType.id,
    category_purpose: 'PERSONAL',
  });
});

test('shows a name another category has under the name field of the edit form', async () => {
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
    http.put(`http://localhost/api/accounting/accounts/${groceries.id}`, () =>
      HttpResponse.json(
        {
          error_code: 'NAME_ALREADY_EXISTS',
          message: 'This name is already taken',
        } satisfies components['schemas']['ErrorResponse'],
        { status: 409 },
      ),
    ),
  );
  const user = userEvent.setup();
  render(
    <CategoryForm
      mode={{ kind: 'edit', category: groceries, relatedQueryKeys: [], onSaved: vi.fn() }}
      categoryPurposes={categoryPurposes}
      onBack={vi.fn()}
    />,
  );
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Save changes' }));

  // assert
  expect(await screen.findByText('This name is already taken')).toBeInTheDocument();
});

test('says a name an active category holds while it is typed and keeps Create category disabled', async () => {
  // arrange
  let lookupQuery = new URLSearchParams();
  server.use(
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      lookupQuery = new URL(request.url).searchParams;
      const items = lookupQuery.get('search_term') === 'groceries' ? [groceries] : [];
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
    <CategoryForm
      mode={{ kind: 'create', name: '', onCreated: vi.fn() }}
      categoryPurposes={categoryPurposes}
      onBack={vi.fn()}
    />,
  );
  const name = screen.getByRole('textbox', { name: 'Name' });

  // act
  await user.type(name, 'Groceries');

  // assert
  await vi.waitFor(() => {
    expect(name).toHaveAccessibleDescription('An active category already has this name');
  });
  expect(screen.getByRole('button', { name: 'Create category' })).toBeDisabled();
  expect(lookupQuery.getAll('kinds')).toEqual(['EXPENSE']);
  expect(lookupQuery.getAll('statuses')).toEqual(['ACTIVE']);
  // a name that differs only by one letter is free
  await user.type(name, 's');
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Create category' })).toBeEnabled();
  });
  expect(name).not.toHaveAccessibleDescription();
});

test('leaves the edited category out of the names it finds taken', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        items: [groceries],
        total: 1,
        page: 1,
        size: 100,
        pages: 1,
      } satisfies components['schemas']['Page_Account_']),
    ),
  );

  // act
  render(
    <CategoryForm
      mode={{ kind: 'edit', category: groceries, relatedQueryKeys: [], onSaved: vi.fn() }}
      categoryPurposes={categoryPurposes}
      onBack={vi.fn()}
    />,
  );

  // assert
  await vi.waitFor(() => {
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  });
  expect(screen.getByRole('textbox', { name: 'Name' })).not.toHaveAccessibleDescription();
});

test('warns only while the edited category purpose differs from the saved purpose', async () => {
  // arrange
  const user = userEvent.setup();
  render(
    <CategoryForm
      mode={{
        kind: 'edit',
        category: { ...groceries, category_purpose: 'INCOME_COST' },
        relatedQueryKeys: [],
        onSaved: vi.fn(),
      }}
      categoryPurposes={categoryPurposes}
      onBack={vi.fn()}
    />,
  );
  expect(screen.getByRole('radio', { name: 'Income costs' })).toBeChecked();
  expect(screen.queryByText(/Applies to all past transactions/)).not.toBeInTheDocument();

  // act
  await user.click(screen.getByRole('radio', { name: 'Personal' }));

  // assert
  expect(screen.getByText(/Applies to all past transactions/)).toBeInTheDocument();
  await user.click(screen.getByRole('radio', { name: 'Income costs' }));
  expect(screen.queryByText(/Applies to all past transactions/)).not.toBeInTheDocument();
});

test.each(['create', 'edit'] as const)(
  'manages types from the category $kind form and keeps its draft',
  async (kind) => {
    // arrange
    const newType = { ...periodicType, name: 'Annual bills' };
    const path = 'http://localhost/api/accounting/classifications/EXPENSE_CATEGORY';
    let createdCategory: unknown;
    let classifications = [variableType];
    const onCreated = vi.fn();
    let finishSave: () => void = () => undefined;
    const saveResponse = new Promise<void>((resolve) => {
      finishSave = resolve;
    });
    server.use(
      http.get(path, () => HttpResponse.json(classifications)),
      http.post(path, async () => {
        await saveResponse;
        classifications = [variableType, newType];
        return HttpResponse.json(newType, { status: 201 });
      }),
      http.put(path + '/' + newType.id, () => {
        const renamedType = { ...newType, name: 'Annual bills updated' };
        classifications = [variableType, renamedType];
        return HttpResponse.json(renamedType);
      }),
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 1 }),
      ),
      http[kind === 'create' ? 'post' : 'put'](
        'http://localhost/api/accounting/accounts/:accountId?',
        async ({ request }) => {
          createdCategory = await request.json();
          return HttpResponse.json(coffee, { status: 201 });
        },
      ),
    );
    const user = userEvent.setup();
    render(
      <CategoryForm
        mode={
          kind === 'create'
            ? { kind, name: '', onCreated }
            : {
                kind,
                category: { ...groceries, classification_id: variableType.id },
                relatedQueryKeys: [],
                onSaved: vi.fn(),
              }
        }
        categoryPurposes={categoryPurposes}
        onBack={vi.fn()}
      />,
    );
    await user.clear(screen.getByRole('textbox', { name: 'Name' }));
    await user.type(screen.getByRole('textbox', { name: 'Name' }), 'Insurance');
    await user.click(screen.getByRole('radio', { name: 'Income costs' }));

    await user.type(screen.getByRole('textbox', { name: /Description/ }), 'Draft description');

    // act
    await user.click(await screen.findByRole('button', { name: 'Type Variable' }));
    await user.click(screen.getByRole('button', { name: 'Manage types' }));
    await user.click(screen.getByRole('button', { name: 'New type' }));
    await user.type(screen.getByRole('textbox', { name: 'Type name' }), 'Annual bills{Enter}');
    const back = screen.getByRole('button', {
      name: kind === 'create' ? 'Back to creation form' : 'Back to edit form',
    });
    await vi.waitFor(() => {
      expect(back).toBeDisabled();
    });
    expect(screen.getByRole('button', { name: 'Edit Variable' })).toBeDisabled();
    await user.click(back);
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'Category types' })).toBeInTheDocument();
    finishSave();
    expect(await screen.findByRole('button', { name: 'Edit Annual bills' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Annual bills' }));
    await user.clear(screen.getByRole('textbox', { name: 'Type name' }));
    await user.type(
      screen.getByRole('textbox', { name: 'Type name' }),
      'Annual bills updated{Enter}',
    );
    expect(
      await screen.findByRole('button', { name: 'Edit Annual bills updated' }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', {
        name: kind === 'create' ? 'Back to creation form' : 'Back to edit form',
      }),
    );

    // assert
    expect(screen.getByRole('textbox', { name: /Description/ })).toHaveValue('Draft description');
    expect(
      await screen.findByRole('button', { name: 'Type Annual bills updated' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Insurance');
    expect(screen.getByRole('radio', { name: 'Income costs' })).toBeChecked();
    expect(createdCategory).toBeUndefined();
    await vi.waitFor(() => {
      expect(
        screen.getByRole('button', {
          name: kind === 'create' ? 'Create category' : 'Save changes',
        }),
      ).toBeEnabled();
    });
    await user.click(
      screen.getByRole('button', { name: kind === 'create' ? 'Create category' : 'Save changes' }),
    );
    await vi.waitFor(() => {
      expect(createdCategory).toMatchObject({
        name: 'Insurance',
        classification_id: newType.id,
        category_purpose: 'INCOME_COST',
      });
    });
  },
);

test('closes the Type choices when tabbing out and restores Type focus on Escape within the choices', async () => {
  // arrange
  const onClose = vi.fn();
  server.use(
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 1 }),
    ),
  );
  const user = userEvent.setup();
  render(
    <Sheet label="New category" onClose={onClose}>
      <CategoryForm
        mode={{ kind: 'create', name: 'Insurance', onCreated: vi.fn() }}
        categoryPurposes={categoryPurposes}
        onBack={onClose}
      />
    </Sheet>,
  );
  const trigger = await screen.findByRole('button', { name: 'Type Variable' });

  // act
  trigger.focus();
  await user.keyboard('{Enter}');
  expect(screen.getByRole('button', { name: 'Variable' })).toHaveFocus();
  await user.keyboard('{Escape}');

  // assert
  expect(trigger).toHaveFocus();
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole('group', { name: 'Type options' })).not.toBeInTheDocument();
  await user.keyboard('{Enter}');
  await user.tab();
  await user.tab();
  await user.tab();
  await user.tab();
  expect(screen.getByRole('textbox', { name: /Description/ })).toHaveFocus();
  expect(screen.queryByRole('group', { name: 'Type options' })).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Insurance');
});

test.each([
  { kind: 'create', hasOtherType: true },
  { kind: 'edit', hasOtherType: true },
  { kind: 'edit', hasOtherType: false },
] as const)(
  'uses an available type after removing the selected category type ($kind, other: $hasOtherType)',
  async ({ kind, hasOtherType }) => {
    // arrange
    const otherType = periodicType;
    const path = 'http://localhost/api/accounting/classifications/EXPENSE_CATEGORY';
    let classifications = [variableType, fixedType, otherType];
    let created: unknown;
    server.use(
      http.get(path, () => HttpResponse.json(classifications)),
      http.delete(path + '/' + fixedType.id, () => {
        classifications = hasOtherType ? [variableType, otherType] : [variableType];
        return new HttpResponse(null, { status: 204 });
      }),
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({ items: [], total: 0, page: 1, size: 100, pages: 1 }),
      ),
      http[kind === 'create' ? 'post' : 'put'](
        'http://localhost/api/accounting/accounts/:accountId?',
        async ({ request }) => {
          created = await request.json();
          return HttpResponse.json(coffee, { status: 201 });
        },
      ),
    );
    const user = userEvent.setup();
    render(
      <CategoryForm
        mode={
          kind === 'create'
            ? { kind, name: 'Insurance', onCreated: vi.fn() }
            : {
                kind,
                category: { ...groceries, name: 'Insurance', classification_id: fixedType.id },
                relatedQueryKeys: [],
                onSaved: vi.fn(),
              }
        }
        categoryPurposes={categoryPurposes}
        onBack={vi.fn()}
      />,
    );
    if (kind === 'create') {
      await user.click(await screen.findByRole('button', { name: 'Type ' + variableType.name }));
      await user.click(screen.getByRole('button', { name: fixedType.name }));
    } else {
      await screen.findByRole('button', { name: 'Type ' + fixedType.name });
    }

    // act
    await user.click(screen.getByRole('button', { name: 'Type ' + fixedType.name }));
    await user.click(screen.getByRole('button', { name: 'Manage types' }));
    await user.click(await screen.findByRole('button', { name: 'Delete ' + fixedType.name }));
    await user.click(screen.getByRole('button', { name: 'Remove type' }));
    await user.click(
      await screen.findByRole('button', {
        name: kind === 'create' ? 'Back to creation form' : 'Back to edit form',
      }),
    );

    // assert
    expect(screen.getByRole('button', { name: 'Type ' + variableType.name })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Insurance');
    const submit = screen.getByRole('button', {
      name: kind === 'create' ? 'Create category' : 'Save changes',
    });
    await vi.waitFor(() => {
      expect(submit).toBeEnabled();
    });
    await user.click(submit);
    await vi.waitFor(() => {
      expect(created).toMatchObject({ name: 'Insurance', classification_id: variableType.id });
    });
  },
);
