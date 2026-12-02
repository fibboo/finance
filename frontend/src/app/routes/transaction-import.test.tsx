import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, onTestFinished, test } from 'vitest';

import { Component } from '@/app/routes/transaction-import';
import { startSession } from '@/features/auth/api/session';
import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { defaultCategoryTypeId, server } from '@/test/setup';

const importUrl = 'http://localhost/api/accounting/transaction-imports';
const firstImport = {
  id: '3245dc7e-cacd-4b04-9fb0-e51668e4644b',
  status: 'REVIEW',
  file_name: 'transactions.csv',
  file_format: 'CSV',
  row_count: 3,
  error_row_count: 2,
  file_error_row_count: 2,
  entities: [],
  balance_decisions: [],
  duplicate_row_count: 0,
  undecided_duplicate_count: 0,
  is_ready_for_preview: false,
  ignored_columns: ['Notes', 'Card'],
  already_imported_on: '2026-11-20',
  preview: null,
  result: null,
  failure: null,
  created_at: '2026-11-29T15:00:00Z',
  updated_at: '2026-11-29T15:00:00Z',
} as const satisfies components['schemas']['TransactionImport'];

const firstRow = {
  row_number: 4,
  transaction_type: 'EXPENSE',
  transaction_date: null,
  from_name: 'Main account',
  to_name: 'Groceries',
  amount: '42.80',
  currency: 'EUR',
  to_amount: null,
  to_currency: null,
  base_currency_amount: null,
  income_period: null,
  location_name: null,
  comment: null,
  errors: [
    {
      column: 'DATE',
      code: 'INVALID_DATE',
      message: 'Date is invalid',
      correction: 'Use YYYY-MM-DD',
    },
  ],
} as const satisfies components['schemas']['TransactionImportRow'];

const dictionaries = {
  import_columns: [{ key: 'DATE', label: 'Date from dictionary' }],
  transaction_types: [{ key: 'EXPENSE', label: 'Expense' }],
};

test.each(['CSV', 'XLSX'])('requests the %s template with the access token', async (format) => {
  // arrange
  const user = userEvent.setup();
  const requests: { format: string | null; authorization: string | null }[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/template`, ({ request }) => {
      requests.push({
        format: new URL(request.url).searchParams.get('file_format'),
        authorization: request.headers.get('Authorization'),
      });
      return new HttpResponse(null, { status: 503 });
    }),
  );
  startSession('import-access');
  render(<Component />, { initialEntries: ['/import'] });

  // act
  await user.click(await screen.findByRole('button', { name: `${format} template` }));

  // assert
  await waitFor(() => {
    expect(requests).toEqual([{ format, authorization: 'Bearer import-access' }]);
  });
});

test.each([
  {
    status: 422,
    body: { error_code: 'IMPORT_FILE_INVALID', message: 'Missing column Date.' },
    message: 'Missing column Date.',
  },
  {
    status: 413,
    body: null,
    message: 'The file is too large.',
  },
  {
    status: 409,
    body: { error_code: 'IMPORT_IN_PROGRESS', message: 'Import in progress.' },
    message: 'An import is already running. Try again when it finishes.',
  },
])(
  'shows the upload error for HTTP $status beside the file picker',
  async ({ status, body, message }) => {
    // arrange
    const user = userEvent.setup();
    server.use(
      http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
      http.post(importUrl, () =>
        body === null
          ? new HttpResponse('Request Entity Too Large', { status })
          : HttpResponse.json(body, { status }),
      ),
    );
    render(<Component />, { initialEntries: ['/import'] });

    // act
    await user.upload(
      await screen.findByLabelText('Choose an XLSX or CSV file'),
      new File(['Type'], 'invalid.csv', { type: 'text/csv' }),
    );

    // assert
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByText('invalid.csv')).toBeVisible();
    expect(screen.queryByText('Something went wrong. Please try again.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Choose an XLSX or CSV file')).toBeEnabled();
  },
);

test('uploads a file and shows its stored rows, warnings and paginated error filter', async () => {
  // arrange
  const user = userEvent.setup();
  let isUploaded = false;
  let uploadContentType: string | null = null;
  const filteredRequests: (string | null)[] = [];
  server.use(
    http.get(`${importUrl}/current`, () =>
      isUploaded ? HttpResponse.json(firstImport) : new HttpResponse(null, { status: 404 }),
    ),
    http.post(importUrl, ({ request }) => {
      uploadContentType = request.headers.get('Content-Type');
      isUploaded = true;
      return HttpResponse.json(firstImport, { status: 201 });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('page'));
      const filter = params.get('has_errors');
      filteredRequests.push(filter);
      return HttpResponse.json({
        total: filter === 'true' ? 2 : 3,
        page,
        pages: filter === 'true' ? 2 : 1,
        items:
          page === 1 ? [firstRow] : [{ ...firstRow, row_number: 7, from_name: 'Second account' }],
      });
    }),
  );
  render(<Component />, { initialEntries: ['/import'] });

  // act
  await user.upload(
    await screen.findByLabelText('Choose an XLSX or CSV file'),
    new File(['Type,Date'], 'transactions.csv', { type: 'text/csv' }),
  );

  // assert
  expect(await screen.findByRole('heading', { name: 'transactions.csv' })).toBeVisible();
  expect(uploadContentType).toMatch(/^multipart\/form-data; boundary=/);
  expect(screen.getByText('Notes, Card')).toBeVisible();
  expect(screen.getByText('This file was already imported on 20.11.2026.')).toBeVisible();
  expect(await screen.findByText('Date from dictionary')).toBeVisible();
  expect(screen.getByText('Date is invalid')).toBeVisible();
  expect(screen.getByText(/Use YYYY-MM-DD/)).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Only rows with errors' })).toBeChecked();
  expect(filteredRequests).toEqual(['true']);
});

test('moves to the next page of the rows with errors', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(firstImport)),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'));
      return HttpResponse.json({
        total: 2,
        page,
        pages: 2,
        items:
          page === 1 ? [firstRow] : [{ ...firstRow, row_number: 7, from_name: 'Second account' }],
      });
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/import'] });
  expect(await screen.findByText('Main account → Groceries')).toBeVisible();

  // act
  await user.click(screen.getByRole('button', { name: 'Next' }));

  // assert
  expect(await screen.findByText('Second account → Groceries')).toBeVisible();
  expect(new URLSearchParams(router.state.location.search).get('page')).toBe('2');
  expect(new URLSearchParams(router.state.location.search).get('errors')).toBe('true');
});

test('shows every row from the first page when the error filter is turned off', async () => {
  // arrange
  const user = userEvent.setup();
  const filteredRequests: (string | null)[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(firstImport)),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('page'));
      filteredRequests.push(params.get('has_errors'));
      return HttpResponse.json({
        total: 3,
        page,
        pages: 2,
        items:
          page === 1 ? [firstRow] : [{ ...firstRow, row_number: 7, from_name: 'Second account' }],
      });
    }),
  );
  const { router } = render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&page=2&errors=true`],
  });
  expect(await screen.findByText('Second account → Groceries')).toBeVisible();

  // act
  await user.click(screen.getByRole('checkbox', { name: 'Only rows with errors' }));

  // assert
  expect(await screen.findByText('Main account → Groceries')).toBeVisible();
  expect(filteredRequests).toEqual(['true', null]);
  expect(new URLSearchParams(router.state.location.search).get('page')).toBeNull();
  expect(new URLSearchParams(router.state.location.search).get('errors')).toBe('false');
});

test('resumes an open import from the URL and replaces it with another file', async () => {
  // arrange
  const user = userEvent.setup();
  const replacement = {
    ...firstImport,
    id: 'd9434576-1543-4fbe-b6f7-903632b3bb13',
    file_name: 'updated.xlsx',
    file_format: 'XLSX',
    row_count: 1,
    error_row_count: 1,
    file_error_row_count: 1,
  } as const;
  let currentImport: components['schemas']['TransactionImport'] = firstImport;
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({ ...firstImport, status: 'CANCELLED' }),
    ),
    http.post(importUrl, () => {
      currentImport = replacement;
      return HttpResponse.json(replacement, { status: 201 });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/:importId/rows`, () =>
      HttpResponse.json({ total: 1, pages: 1, page: 1, items: [firstRow] }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&page=2&errors=false`],
  });
  expect(await screen.findByRole('heading', { name: firstImport.file_name })).toBeVisible();

  // act
  await user.upload(
    screen.getByLabelText('Upload another file'),
    new File(['xlsx'], replacement.file_name),
  );

  // assert
  expect(await screen.findByRole('heading', { name: replacement.file_name })).toBeVisible();
  expect(await screen.findByRole('checkbox', { name: 'Only rows with errors' })).toBeChecked();
  expect(screen.queryByText(/Page 2/)).not.toBeInTheDocument();
});

test('discards the open import and returns to the start step', async () => {
  // arrange
  const user = userEvent.setup();
  let currentImport: components['schemas']['TransactionImport'] | null = firstImport;
  const discarded: string[] = [];
  server.use(
    http.get(`${importUrl}/current`, () =>
      currentImport === null
        ? new HttpResponse(null, { status: 404 })
        : HttpResponse.json(currentImport),
    ),
    http.delete(`${importUrl}/:importId`, ({ params }) => {
      discarded.push(String(params['importId']));
      currentImport = null;
      return HttpResponse.json({ ...firstImport, status: 'CANCELLED' });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/:importId/rows`, () =>
      HttpResponse.json({ total: 1, pages: 1, page: 1, items: [firstRow] }),
    ),
  );
  render(<Component />, { initialEntries: ['/import'] });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Discard' }));

  // assert
  expect(await screen.findByRole('heading', { name: 'Get the template' })).toBeVisible();
  expect(discarded).toEqual([firstImport.id]);
});

test.each([
  { importId: firstImport.id, page: '2', errors: 'false', expectedPage: '2', expectedFilter: null },
  {
    importId: firstImport.id,
    page: '0',
    errors: 'invalid',
    expectedPage: '1',
    expectedFilter: 'true',
  },
  {
    importId: 'd9434576-1543-4fbe-b6f7-903632b3bb13',
    page: '2',
    errors: 'false',
    expectedPage: '1',
    expectedFilter: 'true',
  },
])(
  'restores valid row controls from the URL for the active import ($importId, $page, $errors)',
  async ({ importId, page, errors, expectedPage, expectedFilter }) => {
    // arrange
    server.use(
      http.get(`${importUrl}/current`, () => HttpResponse.json(firstImport)),
      http.get(`${importUrl}/:importId`, () => new HttpResponse(null, { status: 404 })),
      http.get('http://localhost/api/dictionaries/accounting', () =>
        HttpResponse.json(dictionaries),
      ),
      http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
        const params = new URL(request.url).searchParams;
        if (params.get('page') !== expectedPage || params.get('has_errors') !== expectedFilter) {
          return new HttpResponse(null, { status: 400 });
        }
        return HttpResponse.json({
          total: 3,
          pages: 2,
          page: Number(expectedPage),
          items: [firstRow],
        });
      }),
    );

    // act
    render(<Component />, {
      initialEntries: [`/import?import=${importId}&page=${page}&errors=${errors}`],
    });

    // assert
    expect(await screen.findByText(`Page ${expectedPage} of 2`)).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Only rows with errors' })).toHaveProperty(
      'checked',
      expectedFilter === 'true',
    );
  },
);

test('updates the default error filter when the open import gains row errors', async () => {
  // arrange
  let errorRowCount = 0;
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: errorRowCount,
        file_error_row_count: errorRowCount,
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const hasErrors = new URL(request.url).searchParams.get('has_errors') === 'true';
      return HttpResponse.json({
        total: 1,
        pages: 1,
        page: 1,
        items: [hasErrors ? firstRow : { ...firstRow, errors: [] }],
      });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=file`],
  });
  expect(await screen.findByText('Main account → Groceries')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Only rows with errors' })).not.toBeChecked();

  // act
  errorRowCount = 2;
  act(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
  });

  // assert
  expect(await screen.findByText('Date is invalid')).toBeVisible();
  expect(screen.getByRole('checkbox', { name: 'Only rows with errors' })).toBeChecked();
});

const matchDictionaries = {
  ...dictionaries,
  import_entity_kinds: [
    { key: 'MONEY_ACCOUNT', label: 'Money accounts' },
    { key: 'CATEGORY', label: 'Categories' },
    { key: 'INCOME_SOURCE', label: 'Income sources' },
    { key: 'LOCATION', label: 'Locations' },
  ],
  import_match_issues: [
    { key: 'AMBIGUOUS', label: 'Several matches' },
    { key: 'UNASSIGNED', label: 'Not assigned' },
  ],
  category_purposes: [
    { key: 'PERSONAL', label: 'Personal' },
    { key: 'INCOME_COST', label: 'Income cost' },
  ],
};

const residentAccountId = 'b5518716-647b-4e11-9a64-7c15d3327cd1';
const secondAccountId = 'd4cd46ed-a7ba-4920-a9b1-30adc38899a3';
const sourceId = 'f644adc5-3d27-47a0-bc56-05f4b0b27bc8';
const existingTransactionId = 'bc0bddcb-eabd-4ee2-8a66-642588ab43a3';
const destination = {
  id: residentAccountId,
  name: 'Existing wallet',
  currency: 'EUR',
  kind: 'ASSET',
};
const sourceDecision = {
  kind: 'INCOME_SOURCE',
  name: 'Freelance',
  currency: null,
  action: 'USE_EXISTING',
  entity_id: sourceId,
} as const;

test('opens Match and saves a candidate from another catalog page alongside existing decisions', async () => {
  // arrange
  const user = userEvent.setup();
  const walletGroup = {
    kind: 'MONEY_ACCOUNT',
    name: 'Imported wallet',
    currency: 'EUR',
    row_count: 1,
    issue: 'AMBIGUOUS',
    candidate_ids: [residentAccountId],
    decisions: [],
  } satisfies components['schemas']['ImportEntityGroup'];
  const sourceGroup = {
    kind: 'INCOME_SOURCE',
    name: 'Freelance',
    currency: null,
    row_count: 1,
    issue: null,
    candidate_ids: [sourceId],
    decisions: [sourceDecision],
  } satisfies components['schemas']['ImportEntityGroup'];
  const walletDecision = {
    kind: 'MONEY_ACCOUNT',
    name: 'Imported wallet',
    currency: 'EUR',
    action: 'USE_EXISTING',
    entity_id: secondAccountId,
  } as const;
  const duplicateDecision = {
    row_number: 4,
    is_kept: true,
    duplicate_transaction_id: existingTransactionId,
  } as const;
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    entities: [walletGroup, sourceGroup],
    duplicate_row_count: 1,
  };
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', ({ request }) => {
      const page = Number(new URL(request.url).searchParams.get('page'));
      const items =
        page === 1
          ? [destination, { id: sourceId, name: 'Freelance', kind: 'INCOME', currency: null }]
          : [{ ...destination, id: secondAccountId, name: 'Another wallet' }];
      return HttpResponse.json({ page, pages: 2, total: 3, items });
    }),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, total: 0, items: [] }),
    ),
    http.get(`http://localhost/api/accounting/transactions/${existingTransactionId}`, () =>
      HttpResponse.json({
        transaction_type: 'INCOME',
        transaction_date: '2026-11-20',
        comment: 'Matching ledger entry',
        location: null,
        postings: [
          {
            account: { id: sourceId, name: 'Freelance', kind: 'INCOME' },
            amount: '-20.00',
            currency: 'EUR',
          },
          { account: destination, amount: '20.00', currency: 'EUR' },
        ],
      }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        total: 1,
        items: [{ ...firstRow, is_kept: true, duplicate_transaction_id: existingTransactionId }],
      }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      currentImport = {
        ...currentImport,
        is_ready_for_preview: true,
        error_row_count: 0,
        entities: [{ ...walletGroup, issue: null, decisions: [walletDecision] }, sourceGroup],
      };
      return HttpResponse.json(currentImport);
    }),
  );
  const { router } = render(<Component />, { initialEntries: ['/import'] });

  // act
  await user.click(await screen.findByRole('button', { name: 'Continue to matching' }));
  expect(await screen.findByRole('heading', { name: 'Match the names' })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled();
  await user.click(await screen.findByRole('button', { name: /Imported wallet/ }));
  expect(screen.getByRole('button', { name: /Existing wallet/ })).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Choose another' }));
  await user.type(screen.getByRole('searchbox', { name: 'Search existing entries' }), 'Another');
  await user.click(screen.getByRole('button', { name: /Another wallet/ }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  });
  expect(await screen.findByText('Matching ledger entry')).toBeVisible();
  expect(screen.getByText('Freelance → Existing wallet')).toBeVisible();
  expect(requests).toEqual([
    { entities: [walletDecision, sourceDecision], duplicates: [duplicateDecision] },
  ]);
  expect(new URLSearchParams(router.state.location.search).get('step')).toBe('match');
  await user.click(screen.getByRole('button', { name: 'Back to the file' }));
  expect(await screen.findByRole('heading', { name: firstImport.file_name })).toBeVisible();
});

test('saves changes to a proposed category as its fields are edited', async () => {
  // arrange
  const user = userEvent.setup();
  const categoryDecision = {
    kind: 'CATEGORY',
    name: 'Gifts',
    currency: null,
    action: 'CREATE',
    new_entity: { name: 'Gifts', category_purpose: 'PERSONAL' },
  } as const;
  const group = {
    kind: 'CATEGORY',
    name: 'Gifts',
    currency: null,
    row_count: 1,
    issue: null,
    candidate_ids: [],
    decisions: [categoryDecision],
  } satisfies components['schemas']['ImportEntityGroup'];
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    entities: [group],
  };
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      const edited = {
        ...categoryDecision,
        new_entity: {
          ...categoryDecision.new_entity,
          name: 'Birthday gifts',
          classification_id: defaultCategoryTypeId,
        },
      };
      currentImport = { ...currentImport, entities: [{ ...group, decisions: [edited] }] };
      return HttpResponse.json(currentImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  await user.click(await screen.findByRole('button', { name: /Gifts/ }));

  // act
  const name = screen.getByRole('textbox', { name: 'Name' });
  await user.clear(name);
  await user.type(name, 'Birthday gifts');
  await user.tab();

  // assert
  expect(await screen.findByText('Birthday gifts')).toBeVisible();
  expect(requests).toEqual([
    {
      entities: [
        {
          ...categoryDecision,
          new_entity: {
            name: 'Birthday gifts',
            currency: null,
            classification_id: null,
            category_purpose: 'PERSONAL',
          },
        },
      ],
      duplicates: [],
    },
  ]);
});

const giftsGroup = {
  kind: 'CATEGORY',
  name: 'Gifts',
  currency: null,
  row_count: 1,
  issue: null,
  candidate_ids: [],
  decisions: [
    {
      kind: 'CATEGORY',
      name: 'Gifts',
      currency: null,
      action: 'CREATE',
      new_entity: { name: 'Gifts', category_purpose: 'PERSONAL' },
    },
  ],
} satisfies components['schemas']['ImportEntityGroup'];

test('keeps an existing match until a new category is confirmed with Save creation', async () => {
  // arrange
  const user = userEvent.setup();
  const group = {
    ...giftsGroup,
    candidate_ids: [sourceId],
    decisions: [
      {
        kind: 'CATEGORY',
        name: 'Gifts',
        currency: null,
        action: 'USE_EXISTING',
        entity_id: sourceId,
      },
    ],
  } satisfies components['schemas']['ImportEntityGroup'];
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({ ...firstImport, error_row_count: 0, entities: [group] }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      return HttpResponse.json({ ...firstImport, entities: [group] });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  await user.click(await screen.findByRole('button', { name: /Gifts/ }));
  await user.click(screen.getByRole('button', { name: 'Create' }));

  await user.click(await screen.findByRole('button', { name: 'Type Standard' }));

  // act
  await user.click(
    within(screen.getByRole('group', { name: 'Type options' })).getByRole('button', {
      name: 'Standard',
    }),
  );

  // assert
  expect(screen.getByRole('button', { name: 'Save creation' })).toBeVisible();
  expect(requests).toEqual([]);
});

test.each([
  {
    classificationKind: 'MONEY_ACCOUNT',
    group: {
      kind: 'MONEY_ACCOUNT',
      name: 'Travel card',
      currency: 'EUR',
      row_count: 1,
      issue: null,
      candidate_ids: [],
      decisions: [
        {
          kind: 'MONEY_ACCOUNT',
          name: 'Travel card',
          currency: 'EUR',
          action: 'CREATE',
          new_entity: { name: 'Travel card', currency: 'EUR' },
        },
      ],
    },
    newEntity: { name: 'Travel card', currency: 'EUR', category_purpose: null },
  },
  {
    classificationKind: 'EXPENSE_CATEGORY',
    group: giftsGroup,
    newEntity: { name: 'Gifts', currency: null, category_purpose: 'PERSONAL' },
  },
] as const)(
  'adds a $classificationKind type while matching and saves it into the creation',
  async ({ classificationKind, group, newEntity }) => {
    // arrange
    const user = userEvent.setup();
    const travelType = {
      id: '7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d',
      name: 'Travel',
      kind: classificationKind,
      is_default: false,
    } satisfies components['schemas']['Classification'];
    const typesUrl = `http://localhost/api/accounting/classifications/${classificationKind}`;
    let types: components['schemas']['Classification'][] = [
      { id: defaultCategoryTypeId, name: 'Standard', kind: classificationKind, is_default: true },
    ];
    const requests: unknown[] = [];
    server.use(
      http.get(`${importUrl}/current`, () =>
        HttpResponse.json({ ...firstImport, error_row_count: 0, entities: [group] }),
      ),
      http.get('http://localhost/api/dictionaries/accounting', () =>
        HttpResponse.json(matchDictionaries),
      ),
      http.get('http://localhost/api/accounting/accounts', () =>
        HttpResponse.json({ page: 1, pages: 0, items: [] }),
      ),
      http.get('http://localhost/api/accounting/locations', () =>
        HttpResponse.json({ page: 1, pages: 0, items: [] }),
      ),
      http.get(typesUrl, () => HttpResponse.json(types)),
      http.post(typesUrl, () => {
        types = [...types, travelType];
        return HttpResponse.json(travelType, { status: 201 });
      }),
      http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
        requests.push(await request.json());
        return HttpResponse.json({ ...firstImport, entities: [group] });
      }),
    );
    render(<Component />, {
      initialEntries: [`/import?import=${firstImport.id}&step=match`],
    });
    await user.click(await screen.findByRole('button', { name: new RegExp(group.name) }));
    await user.click(await screen.findByRole('button', { name: 'Type Standard' }));
    await user.click(screen.getByRole('button', { name: 'Manage types' }));
    await user.click(screen.getByRole('button', { name: 'New type' }));

    // act
    await user.type(screen.getByRole('textbox', { name: 'Type name' }), 'Travel{Enter}');

    // assert
    await waitFor(() => {
      expect(requests).toEqual([
        {
          entities: [
            {
              kind: group.kind,
              name: group.name,
              currency: group.currency,
              action: 'CREATE',
              new_entity: { ...newEntity, classification_id: travelType.id },
            },
          ],
          duplicates: [],
        },
      ]);
    });
    expect(await screen.findByRole('button', { name: 'Type Travel' })).toBeInTheDocument();
  },
);

test('reads the import again after the types are managed from matching', async () => {
  // arrange
  const user = userEvent.setup();
  let importReads = 0;
  server.use(
    http.get(`${importUrl}/current`, () => {
      importReads += 1;
      return HttpResponse.json({ ...firstImport, error_row_count: 0, entities: [giftsGroup] });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  await user.click(await screen.findByRole('button', { name: /Gifts/ }));
  await user.click(await screen.findByRole('button', { name: 'Type Standard' }));
  await user.click(screen.getByRole('button', { name: 'Manage types' }));
  const readsBeforeClose = importReads;

  // act
  await user.click(screen.getByRole('button', { name: 'Back to creation form' }));

  // assert
  await waitFor(() => {
    expect(importReads).toBeGreaterThan(readsBeforeClose);
  });
});

test('opens matching for an import whose errors are all names to match', async () => {
  // arrange
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 1,
        file_error_row_count: 0,
        entities: [giftsGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/import'] });

  // assert
  expect(await screen.findByRole('heading', { name: 'Match the names' })).toBeVisible();
});

test('opens the file of a clean import from the progress', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 1,
        file_error_row_count: 0,
        entities: [giftsGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ items: [firstRow], total: 1, page: 1, size: 100, pages: 1 }),
    ),
  );
  render(<Component />, { initialEntries: ['/import'] });
  const steps = await screen.findByRole('list', { name: 'Import steps' });

  // act
  await user.click(await within(steps).findByRole('link', { name: 'File' }));

  // assert
  expect(await screen.findByRole('heading', { name: firstImport.file_name })).toBeVisible();
  expect(screen.getByRole('button', { name: 'Continue to matching' })).toBeEnabled();
  expect(screen.queryByText('1 with errors')).not.toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: 'Only rows with errors' })).not.toBeChecked();
});

test('opens the first name to decide from the summary', async () => {
  // arrange
  const user = userEvent.setup();
  const walletGroup = {
    kind: 'MONEY_ACCOUNT',
    name: 'Imported wallet',
    currency: 'EUR',
    row_count: 1,
    issue: 'AMBIGUOUS',
    candidate_ids: [],
    decisions: [],
  } satisfies components['schemas']['ImportEntityGroup'];
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 0,
        file_error_row_count: 0,
        entities: [giftsGroup, walletGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  const wallet = await screen.findByRole('button', { name: /Imported wallet/ });
  expect(screen.queryByRole('button', { name: /duplicates to decide/ })).not.toBeInTheDocument();

  // act
  await user.click(screen.getByRole('button', { name: '1 name to decide' }));

  // assert
  expect(wallet).toHaveAttribute('aria-expanded', 'true');
  expect(wallet).toHaveFocus();
  expect(screen.getByRole('button', { name: /Gifts/ })).toHaveAttribute('aria-expanded', 'false');
});

test('scrolls to the duplicates from the summary', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 0,
        file_error_row_count: 0,
        duplicate_row_count: 1,
        undecided_duplicate_count: 1,
        entities: [giftsGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [{ ...firstRow, errors: [], duplicate_transaction_id: existingTransactionId }],
      }),
    ),
    http.get(
      `http://localhost/api/accounting/transactions/${existingTransactionId}`,
      () => new HttpResponse(null, { status: 404 }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: '1 duplicate to decide' }));

  // assert
  expect(screen.getByRole('heading', { name: /Possible duplicates/ })).toHaveFocus();
});

test('opens the File rows with errors from the summary', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 1,
        file_error_row_count: 0,
        entities: [giftsGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ items: [firstRow], total: 1, page: 1, size: 100, pages: 1 }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: /1 row with errors/ }));

  // assert
  expect(await screen.findByRole('checkbox', { name: 'Only rows with errors' })).toBeChecked();
  expect(await screen.findByText('Main account → Groceries')).toBeVisible();
});

test('shows every chosen parameter of a creation in the group list', async () => {
  // arrange
  const cardGroup = {
    kind: 'MONEY_ACCOUNT',
    name: 'Backup',
    currency: 'USD',
    row_count: 418,
    issue: null,
    candidate_ids: [],
    decisions: [
      {
        kind: 'MONEY_ACCOUNT',
        name: 'Backup',
        currency: 'USD',
        action: 'CREATE',
        new_entity: { name: 'Business account', currency: 'USD', classification_id: null },
      },
    ],
  } satisfies components['schemas']['ImportEntityGroup'];
  const feesGroup = {
    ...giftsGroup,
    name: 'Fees',
    decisions: [
      {
        kind: 'CATEGORY',
        name: 'Fees',
        currency: null,
        action: 'CREATE',
        new_entity: { name: 'Fees', category_purpose: 'INCOME_COST' },
      },
    ],
  } satisfies components['schemas']['ImportEntityGroup'];
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...firstImport,
        error_row_count: 0,
        entities: [cardGroup, giftsGroup, feesGroup],
      }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });

  // assert
  expect(await screen.findByText('USD · Standard')).toBeVisible();
  expect(screen.getByText('Business account')).toBeVisible();
  expect(screen.getByText('Standard · Personal')).toBeVisible();
  // an income cost is set apart the way the rest of the app marks it, so its label is a node of its own
  expect(screen.getByText('Income cost')).toBeVisible();
});

test('shows the fields the backend rejected when a decision is saved', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({ ...firstImport, error_row_count: 1, entities: [giftsGroup] }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, () =>
      HttpResponse.json(
        {
          detail: [
            {
              loc: ['body', 'entities', 0, 'new_entity', 'name'],
              msg: 'Name is not allowed',
              type: 'value_error',
            },
          ],
        },
        { status: 422 },
      ),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  expect(await screen.findByText(/1 row with errors/)).toBeVisible();
  await user.click(await screen.findByRole('button', { name: /Gifts/ }));

  // act
  await user.type(screen.getByRole('textbox', { name: 'Name' }), ' for friends');
  await user.tab();

  // assert
  expect(await screen.findByText('The decision was not saved: Name is not allowed')).toBeVisible();
});

test('assigns selected and remaining blank accounts without resubmitting assigned cells', async () => {
  // arrange
  const user = userEvent.setup();
  const group = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    row_count: 2,
    issue: 'AMBIGUOUS',
    candidate_ids: [residentAccountId, secondAccountId],
    decisions: [],
  } satisfies components['schemas']['ImportEntityGroup'];
  const blankRows = [
    { ...firstRow, from_name: null, errors: [] },
    { ...firstRow, from_name: null, row_number: 8, errors: [] },
  ];
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    entities: [group],
  };
  const firstDecision = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    action: 'USE_EXISTING',
    entity_id: residentAccountId,
    column: 'FROM',
    row_numbers: [4],
  } satisfies components['schemas']['ImportEntityDecision'];
  const secondDecision = {
    ...firstDecision,
    entity_id: secondAccountId,
    row_numbers: [8],
  } satisfies components['schemas']['ImportEntityDecision'];
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [destination, { ...destination, id: secondAccountId, name: 'Another wallet' }],
      }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      if (
        params.get('entity_kind') !== 'MONEY_ACCOUNT' ||
        params.get('entity_currency') !== 'EUR' ||
        params.has('entity_name')
      ) {
        return new HttpResponse(null, { status: 400 });
      }
      return HttpResponse.json({ page: 1, pages: 1, total: 2, items: blankRows });
    }),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      const decisions = requests.length === 1 ? [firstDecision] : [firstDecision, secondDecision];
      currentImport = {
        ...currentImport,
        entities: [{ ...group, issue: decisions.length === 1 ? 'UNASSIGNED' : null, decisions }],
      };
      return HttpResponse.json(currentImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  await user.click(await screen.findByRole('button', { name: /Blank · EUR/ }));

  // act
  const first = await screen.findByRole('checkbox', { name: 'Row 4 From' });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Account' }), residentAccountId);
  await user.click(first);
  await user.click(screen.getByRole('button', { name: 'Apply to selected (1)' }));
  await waitFor(() => {
    expect(first).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Account' })).toBeEnabled();
  });
  await user.selectOptions(screen.getByRole('combobox', { name: 'Account' }), secondAccountId);
  await user.click(screen.getByRole('button', { name: 'Apply to remaining (1)' }));

  // assert
  expect(await screen.findByText('Another wallet → Groceries')).toBeVisible();
  expect(requests).toEqual([
    { entities: [firstDecision], duplicates: [] },
    { entities: [firstDecision, secondDecision], duplicates: [] },
  ]);
});

test('keeps a single duplicate and skips every duplicate across pages while keeping entity decisions', async () => {
  // arrange
  const user = userEvent.setup();
  const sourceGroup = {
    kind: 'INCOME_SOURCE',
    name: 'Freelance',
    currency: null,
    row_count: 1,
    issue: null,
    candidate_ids: [sourceId],
    decisions: [sourceDecision],
  } satisfies components['schemas']['ImportEntityGroup'];
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    entities: [sourceGroup],
    duplicate_row_count: 2,
    undecided_duplicate_count: 2,
  };
  const ledgerDuplicateRow = {
    ...firstRow,
    transaction_date: '2026-11-20',
    from_name: 'Card',
    amount: '12.00',
    location_name: 'Corner shop',
    errors: [],
    duplicate_transaction_id: existingTransactionId,
  } satisfies components['schemas']['TransactionImportRow'];
  let duplicateRows: components['schemas']['TransactionImportRow'][] = [
    { ...ledgerDuplicateRow, comment: 'Coffee with Anna' },
    { ...ledgerDuplicateRow, row_number: 6 },
  ];
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [{ id: sourceId, name: 'Freelance', kind: 'INCOME', currency: null }],
      }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const page = Number(params.get('page'));
      return HttpResponse.json({ page, pages: 2, items: duplicateRows.slice(page - 1, page) });
    }),
    http.get(`http://localhost/api/accounting/transactions/${existingTransactionId}`, () =>
      HttpResponse.json({
        transaction_type: 'EXPENSE',
        transaction_date: '2026-11-20',
        comment: 'Matching ledger entry',
        location: { id: '6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c', name: 'Corner shop' },
        postings: [
          {
            account: { id: 'aa0bddcb-eabd-4ee2-8a66-642588ab43a3', name: 'Card', kind: 'ASSET' },
            amount: '-12.00',
            currency: 'EUR',
          },
          {
            account: {
              id: 'ab0bddcb-eabd-4ee2-8a66-642588ab43a3',
              name: 'Groceries',
              kind: 'EXPENSE',
            },
            amount: '12.00',
            currency: 'EUR',
          },
        ],
      }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      if (requests.length === 1) {
        duplicateRows = duplicateRows.map((row) =>
          row.row_number === 4 ? { ...row, is_kept: true } : row,
        );
        currentImport = { ...currentImport, undecided_duplicate_count: 1 };
      } else {
        duplicateRows = duplicateRows.map((row) => ({ ...row, is_kept: false }));
        currentImport = {
          ...currentImport,
          undecided_duplicate_count: 0,
          is_ready_for_preview: true,
        };
      }
      return HttpResponse.json(currentImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Keep row 4' }));
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Keep row 4' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Skip all' })).toBeEnabled();
  });
  await user.click(screen.getByRole('button', { name: 'Skip all' }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Skip row 6' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
  expect(screen.getAllByText('Matching ledger entry')).toHaveLength(2);
  expect(screen.getByText('Coffee with Anna')).toBeVisible();
  // both sides show every field the user compares
  expect(screen.getAllByText('Card → Groceries')).toHaveLength(4);
  expect(screen.getAllByText('20.11.2026 · 12.00 EUR')).toHaveLength(4);
  expect(screen.getAllByText('Corner shop')).toHaveLength(4);
  expect(requests).toEqual([
    {
      entities: [sourceDecision],
      duplicates: [
        { row_number: 4, is_kept: true, duplicate_transaction_id: existingTransactionId },
      ],
    },
    {
      entities: [sourceDecision],
      duplicates: [
        { row_number: 4, is_kept: false, duplicate_transaction_id: existingTransactionId },
        { row_number: 6, is_kept: false, duplicate_transaction_id: existingTransactionId },
      ],
    },
  ]);
});

test('prevents giving both blank sides of a transfer the same account', async () => {
  // arrange
  const user = userEvent.setup();
  const group = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    row_count: 1,
    issue: 'AMBIGUOUS',
    candidate_ids: [residentAccountId, secondAccountId],
    decisions: [],
  } satisfies components['schemas']['ImportEntityGroup'];
  const transfer = {
    ...firstRow,
    transaction_type: 'TRANSFER',
    from_name: null,
    to_name: null,
    to_amount: firstRow.amount,
    to_currency: 'EUR',
    errors: [],
  } satisfies components['schemas']['TransactionImportRow'];
  const from = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    action: 'USE_EXISTING',
    entity_id: residentAccountId,
    column: 'FROM',
    row_numbers: [4],
  } satisfies components['schemas']['ImportEntityDecision'];
  const to = {
    ...from,
    entity_id: secondAccountId,
    column: 'TO',
  } satisfies components['schemas']['ImportEntityDecision'];
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    entities: [group],
  };
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [destination, { ...destination, id: secondAccountId, name: 'Another wallet' }],
      }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ page: 1, pages: 1, items: [transfer] }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      const decisions = requests.length === 1 ? [from] : [from, to];
      currentImport = {
        ...currentImport,
        is_ready_for_preview: decisions.length === 2,
        entities: [{ ...group, issue: decisions.length === 1 ? 'UNASSIGNED' : null, decisions }],
      };
      return HttpResponse.json(currentImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  await user.click(await screen.findByRole('button', { name: /Blank · EUR/ }));
  const fromCell = await screen.findByRole('checkbox', { name: 'Row 4 From' });
  const toCell = screen.getByRole('checkbox', { name: 'Row 4 To' });
  const account = screen.getByRole('combobox', { name: 'Account' });

  // act
  await user.selectOptions(account, residentAccountId);
  expect(screen.getByRole('button', { name: 'Apply to remaining (2)' })).toBeDisabled();
  await user.click(fromCell);
  await user.click(toCell);
  expect(screen.getByRole('button', { name: 'Apply to selected (2)' })).toBeDisabled();
  expect(screen.getByText(/A transfer needs two different accounts/)).toBeVisible();
  await user.click(toCell);
  await user.click(screen.getByRole('button', { name: 'Apply to selected (1)' }));
  await waitFor(() => {
    expect(fromCell).toBeDisabled();
    expect(account).toBeEnabled();
  });
  expect(screen.getByRole('button', { name: 'Apply to remaining (1)' })).toBeDisabled();
  await user.selectOptions(account, secondAccountId);
  await user.click(screen.getByRole('button', { name: 'Apply to remaining (1)' }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  });
  expect(requests).toEqual([
    { entities: [from], duplicates: [] },
    { entities: [from, to], duplicates: [] },
  ]);
});

test('reopens Match to replace a saved same-account conflict without changing other assignments', async () => {
  // arrange
  const user = userEvent.setup();
  const original = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    action: 'USE_EXISTING',
    entity_id: residentAccountId,
  } satisfies components['schemas']['ImportEntityDecision'];
  const group = {
    kind: 'MONEY_ACCOUNT',
    name: null,
    currency: 'EUR',
    row_count: 2,
    issue: null,
    candidate_ids: [residentAccountId, secondAccountId],
    decisions: [original],
  } satisfies components['schemas']['ImportEntityGroup'];
  const transfer = {
    ...firstRow,
    transaction_type: 'TRANSFER',
    from_name: null,
    to_name: null,
    to_amount: firstRow.amount,
    to_currency: 'EUR',
    errors: [
      {
        column: 'TO',
        code: 'SAME_ACCOUNT',
        message: 'A transfer needs two different accounts',
        correction: null,
      },
    ],
  } satisfies components['schemas']['TransactionImportRow'];
  const expense = { ...firstRow, from_name: null, row_number: 8, errors: [] };
  const retained = {
    ...original,
    column: 'FROM',
    row_numbers: [4, 8],
  } satisfies components['schemas']['ImportEntityDecision'];
  const replacement = {
    ...original,
    entity_id: secondAccountId,
    column: 'TO',
    row_numbers: [4],
  } satisfies components['schemas']['ImportEntityDecision'];
  let currentImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    error_row_count: 1,
    entities: [group],
  };
  const requests: unknown[] = [];
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [destination, { ...destination, id: secondAccountId, name: 'Another wallet' }],
      }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 0, items: [] }),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [{ ...transfer, errors: requests.length === 0 ? transfer.errors : [] }, expense],
      }),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      currentImport = {
        ...currentImport,
        error_row_count: 0,
        is_ready_for_preview: true,
        entities: [{ ...group, decisions: [retained, replacement] }],
      };
      return HttpResponse.json(currentImport);
    }),
  );
  render(<Component />, { initialEntries: ['/import'] });

  // act
  await user.click(await screen.findByRole('button', { name: 'Continue to matching' }));
  await user.click(await screen.findByRole('button', { name: /Blank · EUR/ }));
  const toCell = await screen.findByRole('checkbox', { name: 'Row 4 To' });
  expect(toCell).toBeEnabled();
  expect(screen.getByRole('checkbox', { name: 'Row 8 From' })).toBeDisabled();
  await user.selectOptions(screen.getByRole('combobox', { name: 'Account' }), secondAccountId);
  await user.click(toCell);
  await user.click(screen.getByRole('button', { name: 'Apply to selected (1)' }));

  // assert
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Preview' })).toBeEnabled();
  });
  expect(toCell).toBeDisabled();
  expect(requests).toEqual([{ entities: [retained, replacement], duplicates: [] }]);
});

const signedInUser = {
  id: '0b5c1f0e-1d7b-4a52-9f3a-2f1a6f0c8d11',
  username: 'nikita',
  avatar: null,
  registration_provider: 'GOOGLE',
  base_currency: 'EUR',
  external_users: [],
} satisfies components['schemas']['User'];

const readyPreview = {
  added_count: 2,
  adjustment_count: 0,
  adjustment_date: '2026-11-29',
  skipped_count: 1,
  error_row_count: 0,
  created_entity_count: 1,
  import_errors: [],
  balances: [
    {
      account_id: '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
      account_key: 'existing:9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d',
      name: 'Travel card',
      currency: 'USD',
      is_new: false,
      is_active: true,
      balance_before: '-85.00',
      balance_change: '-412.00',
      balance_after_import: '-497.00',
      balance_after: '-497.00',
      real_balance: null,
      adjustment_amount: null,
      adjustment_base_currency_amount: null,
      needs_base_currency_amount: false,
      base_currency_balance_before: '-73.40',
      base_currency_balance_after: '-73.40',
      estimated_base_balance_after: '-429.10',
    },
  ],
  computed_at: '2026-11-29T14:32:00Z',
} satisfies components['schemas']['ImportPreview'];

const previewedImport = {
  ...firstImport,
  error_row_count: 0,
  file_error_row_count: 0,
  is_ready_for_preview: true,
  preview: readyPreview,
} satisfies components['schemas']['TransactionImport'];

test('starts the preview from Match and shows its progress', async () => {
  // arrange
  const user = userEvent.setup();
  let answerPreview = (): void => undefined;
  const previewAnswered = new Promise<void>((resolve) => {
    answerPreview = resolve;
  });
  onTestFinished(() => {
    answerPreview();
  });
  let transactionImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    error_row_count: 0,
    file_error_row_count: 0,
    is_ready_for_preview: true,
  };
  const previewRequests: string[] = [];
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(transactionImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 1, total: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 1, total: 0, items: [] }),
    ),
    http.post(`${importUrl}/${firstImport.id}/preview`, async () => {
      previewRequests.push(firstImport.id);
      await previewAnswered;
      transactionImport = { ...transactionImport, status: 'PREVIEWING' };
      return HttpResponse.json(transactionImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Preview' }));

  // assert
  // the screen stays on Match until the preview request answers
  expect(await screen.findByText('Starting the preview…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Back to the file' })).toBeDisabled();
  const steps = screen.getByRole('list', { name: 'Import steps' });
  expect(within(steps).queryByRole('link', { name: 'File' })).not.toBeInTheDocument();
  answerPreview();
  expect(await screen.findByRole('heading', { name: 'Preparing the preview' })).toBeVisible();
  expect(previewRequests).toEqual([firstImport.id]);
  expect(screen.getByRole('button', { name: 'Back to matching' })).toBeDisabled();
});

test('says the preview is starting on the Preview step while its request runs', async () => {
  // arrange
  const user = userEvent.setup();
  let answerPreview = (): void => undefined;
  const previewAnswered = new Promise<void>((resolve) => {
    answerPreview = resolve;
  });
  onTestFinished(() => {
    answerPreview();
  });
  const transactionImport: components['schemas']['TransactionImport'] = {
    ...firstImport,
    error_row_count: 0,
    file_error_row_count: 0,
    is_ready_for_preview: true,
  };
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(transactionImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.post(`${importUrl}/${firstImport.id}/preview`, async () => {
      await previewAnswered;
      return HttpResponse.json({ ...transactionImport, status: 'PREVIEWING' });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Preview' }));

  // assert
  expect(await screen.findByText('Starting the preview…')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Preview' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Back to matching' })).toBeDisabled();
});

test('opens an available step from the progress and leaves the others as text', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(previewedImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get('http://localhost/api/accounting/accounts', () =>
      HttpResponse.json({ page: 1, pages: 1, total: 0, items: [] }),
    ),
    http.get('http://localhost/api/accounting/locations', () =>
      HttpResponse.json({ page: 1, pages: 1, total: 0, items: [] }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=match`],
  });
  const steps = await screen.findByRole('list', { name: 'Import steps' });

  // act
  await user.click(await within(steps).findByRole('link', { name: 'Preview' }));

  // assert
  expect(await screen.findByRole('button', { name: 'Confirm import' })).toBeVisible();
  expect(within(steps).getByRole('link', { name: 'File' })).toBeVisible();
  expect(within(steps).getByRole('link', { name: 'Match' })).toBeVisible();
  expect(within(steps).queryByRole('link', { name: 'Preview' })).not.toBeInTheDocument();
  expect(within(steps).queryByRole('link', { name: 'Done' })).not.toBeInTheDocument();
});

test('shows the previewed balances and restores a deleted account before previewing again', async () => {
  // arrange
  const user = userEvent.setup();
  const deletedAccountId = '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f';
  const requests: string[] = [];
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        preview: {
          ...readyPreview,
          import_errors: [
            {
              code: 'DELETED_ACCOUNT_TRANSACTION_FORBIDDEN',
              message: 'The import changes the balance of the deleted account Old savings.',
              account_id: deletedAccountId,
            },
          ],
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json({
        ...matchDictionaries,
        currencies: [
          { key: 'EUR', label: 'Euro', minor_units: 2 },
          { key: 'USD', label: 'US Dollar', minor_units: 2 },
        ],
      }),
    ),
    http.post(`http://localhost/api/accounting/accounts/${deletedAccountId}/restore`, () => {
      requests.push('restore');
      return HttpResponse.json({ id: deletedAccountId });
    }),
    http.post(`${importUrl}/${firstImport.id}/preview`, () => {
      requests.push('preview');
      return HttpResponse.json({ ...previewedImport, status: 'PREVIEWING', preview: null });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  expect(await screen.findByText('≈ -€429.10 estimate')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();

  // act
  await user.click(screen.getByRole('button', { name: 'Restore the account' }));

  // assert
  await waitFor(() => {
    expect(requests).toEqual(['restore', 'preview']);
  });
});

test('shows the rows the preview run refused, grouped by reason', async () => {
  // arrange
  const user = userEvent.setup();
  const deletedAccount = 'The account Old savings is deleted';
  const noRate = 'The account Travel card has no rate';
  const refusedRow = (rowNumber: number, message: string) => ({
    ...firstRow,
    row_number: rowNumber,
    transaction_date: '2026-11-29',
    comment: `Note ${String(rowNumber)}`,
    errors: [{ column: null, code: 'TRANSACTION_REFUSED', message, correction: null }],
  });
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        error_row_count: 3,
        preview: { ...readyPreview, error_row_count: 3 },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, ({ request }) => {
      expect(new URL(request.url).searchParams.get('has_errors')).toBe('true');
      return HttpResponse.json({
        page: 1,
        pages: 1,
        items: [
          refusedRow(5, deletedAccount),
          refusedRow(6, noRate),
          refusedRow(9, deletedAccount),
        ],
      });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  const group = await screen.findByText(deletedAccount);
  expect(screen.getByText(noRate)).toBeVisible();
  expect(screen.getByText('2 ×')).toBeVisible();

  // act
  await user.click(group);

  // assert
  expect(await screen.findByText('Row 9')).toBeVisible();
  expect(screen.getByText('Row 5')).toBeVisible();
});

test('drops the refused rows of a run once the preview runs again without errors', async () => {
  // arrange
  const user = userEvent.setup();
  const deletedAccountId = '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f';
  const deletedAccount = 'The account Old savings is deleted';
  let transactionImport: components['schemas']['TransactionImport'] = {
    ...previewedImport,
    error_row_count: 1,
    preview: {
      ...readyPreview,
      error_row_count: 1,
      import_errors: [
        {
          code: 'DELETED_ACCOUNT_TRANSACTION_FORBIDDEN',
          message: 'The import changes the balance of the deleted account Old savings.',
          account_id: deletedAccountId,
        },
      ],
    },
  };
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(transactionImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({
        page: 1,
        pages: 1,
        items: [
          {
            ...firstRow,
            row_number: 5,
            errors: [
              {
                column: null,
                code: 'TRANSACTION_REFUSED',
                message: deletedAccount,
                correction: null,
              },
            ],
          },
        ],
      }),
    ),
    http.post(`http://localhost/api/accounting/accounts/${deletedAccountId}/restore`, () =>
      HttpResponse.json({ id: deletedAccountId }),
    ),
    http.post(`${importUrl}/${firstImport.id}/preview`, () => {
      transactionImport = {
        ...previewedImport,
        preview: { ...readyPreview, computed_at: '2026-11-29T15:00:00Z' },
      };
      return HttpResponse.json(transactionImport);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  expect(await screen.findByText(deletedAccount)).toBeVisible();

  // act
  await user.click(screen.getByRole('button', { name: 'Restore the account' }));

  // assert
  await waitFor(() => {
    expect(screen.queryByRole('heading', { name: 'Rows with errors' })).not.toBeInTheDocument();
  });
  expect(screen.queryByText(deletedAccount)).not.toBeInTheDocument();
});

test('confirms the import, waits for the apply and links to its transactions', async () => {
  // arrange
  const user = userEvent.setup();
  let transactionImport: components['schemas']['TransactionImport'] = previewedImport;
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(transactionImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.post(`${importUrl}/${firstImport.id}/apply`, () => {
      transactionImport = { ...previewedImport, status: 'APPLYING' };
      const applying = transactionImport;
      transactionImport = {
        ...previewedImport,
        status: 'APPLIED',
        result: {
          transaction_count: 2,
          created_entity_count: 1,
          date_from: '2026-03-04',
          date_to: '2026-11-19',
          applied_at: '2026-11-29T14:40:00Z',
        },
      };
      return HttpResponse.json(applying);
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Confirm import' }));

  // assert
  expect(await screen.findByRole('heading', { name: 'Importing the transactions' })).toBeVisible();
  expect(
    await screen.findByRole('heading', { name: 'Import finished' }, { timeout: 5000 }),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'Show the transactions' })).toHaveAttribute(
    'href',
    `/transactions?import_ids=${firstImport.id}`,
  );
  expect(screen.getByText('04.03.2026 – 19.11.2026')).toBeVisible();
});

test('shows the failure of a run that returned the import to review', async () => {
  // arrange
  server.use(
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({ ...firstImport, failure: 'The preview could not finish. Try again.' }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ items: [firstRow], total: 1, page: 1, size: 100, pages: 1 }),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/import'] });

  // assert
  expect(await screen.findByText('The preview could not finish. Try again.')).toBeVisible();
});

test('returns to the start step after discarding the import named in the URL', async () => {
  // arrange
  const user = userEvent.setup();
  let currentImport: components['schemas']['TransactionImport'] | null = firstImport;
  server.use(
    http.get(`${importUrl}/current`, () =>
      currentImport === null
        ? new HttpResponse(null, { status: 404 })
        : HttpResponse.json(currentImport),
    ),
    http.delete(`${importUrl}/:importId`, () => {
      currentImport = null;
      return HttpResponse.json({ ...firstImport, status: 'CANCELLED' });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () => HttpResponse.json(dictionaries)),
    http.get(`${importUrl}/:importId/rows`, () =>
      HttpResponse.json({ total: 1, pages: 1, page: 1, items: [firstRow] }),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=file`],
  });
  await waitFor(() => {
    expect(screen.getByRole('button', { name: 'Discard' })).toBeEnabled();
  });

  // act
  await user.click(screen.getByRole('button', { name: 'Discard' }));

  // assert
  expect(await screen.findByRole('heading', { name: 'Get the template' })).toBeVisible();
});

test('shows the result of an apply that finishes on the screen opened without the import param', async () => {
  // arrange
  let isApplied = false;
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => {
      if (isApplied) {
        return new HttpResponse(null, { status: 404 });
      }
      isApplied = true;
      return HttpResponse.json({ ...previewedImport, status: 'APPLYING' });
    }),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        status: 'APPLIED',
        result: {
          transaction_count: 2,
          created_entity_count: 1,
          date_from: '2026-03-04',
          date_to: '2026-11-19',
          applied_at: '2026-11-29T14:40:00Z',
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/import'] });

  // assert
  expect(await screen.findByRole('heading', { name: 'Importing the transactions' })).toBeVisible();
  expect(
    await screen.findByRole('heading', { name: 'Import finished' }, { timeout: 5000 }),
  ).toBeVisible();
});

test('keeps the preview of a run that finishes on the screen opened without the import param', async () => {
  // arrange
  let isPreviewed = false;
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => {
      if (isPreviewed) {
        return HttpResponse.json(previewedImport);
      }
      isPreviewed = true;
      return HttpResponse.json({ ...previewedImport, status: 'PREVIEWING', preview: null });
    }),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/import'] });

  // assert
  expect(await screen.findByRole('heading', { name: 'Preparing the preview' })).toBeVisible();
  expect(
    await screen.findByRole('button', { name: 'Confirm import' }, { timeout: 5000 }),
  ).toBeEnabled();
});

test('shows the result of an apply when another import opens before the next read', async () => {
  // arrange
  const nextImport = {
    ...firstImport,
    id: '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f',
    file_name: 'next.csv',
  } satisfies components['schemas']['TransactionImport'];
  let isApplied = false;
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => {
      if (isApplied) {
        return HttpResponse.json(nextImport);
      }
      isApplied = true;
      return HttpResponse.json({ ...previewedImport, status: 'APPLYING' });
    }),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        status: 'APPLIED',
        result: {
          transaction_count: 2,
          created_entity_count: 1,
          date_from: '2026-03-04',
          date_to: '2026-11-19',
          applied_at: '2026-11-29T14:40:00Z',
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
  );

  // act
  render(<Component />, { initialEntries: ['/import'] });

  // assert
  expect(await screen.findByRole('heading', { name: 'Importing the transactions' })).toBeVisible();
  expect(
    await screen.findByRole('heading', { name: 'Import finished' }, { timeout: 5000 }),
  ).toBeVisible();
});

test('shows a load error instead of another import when the import in the URL cannot be read', async () => {
  // arrange
  server.use(
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => new HttpResponse(null, { status: 500 })),
  );

  // act
  render(<Component />, { initialEntries: [`/import?import=${firstImport.id}`] });

  // assert
  expect(await screen.findByText('The import could not be loaded.')).toBeVisible();
  expect(screen.queryByRole('heading', { name: 'Get the template' })).not.toBeInTheDocument();
});

test('explains why a deleted account was not restored', async () => {
  // arrange
  const user = userEvent.setup();
  const deletedAccountId = '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f';
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({
        ...previewedImport,
        preview: {
          ...readyPreview,
          import_errors: [
            {
              code: 'DELETED_ACCOUNT_TRANSACTION_FORBIDDEN',
              message: 'The import changes the balance of the deleted account Old savings.',
              account_id: deletedAccountId,
            },
          ],
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
    http.post(`http://localhost/api/accounting/accounts/${deletedAccountId}/restore`, () =>
      HttpResponse.json(
        { error_code: 'INTEGRITY_ERROR', message: 'The account could not be restored.' },
        { status: 409 },
      ),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Restore the account' }));

  // assert
  expect(await screen.findByText(/The account was not restored/)).toBeVisible();
});

test('keeps Confirm import disabled when the preview adds no transactions', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () =>
      HttpResponse.json({ ...previewedImport, preview: { ...readyPreview, added_count: 0 } }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(matchDictionaries),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // assert
  expect(
    await screen.findByText('The import adds no transactions: every row is skipped.'),
  ).toBeVisible();
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
});

const reconciliationDictionaries = {
  ...matchDictionaries,
  currencies: [
    { key: 'EUR', label: 'Euro', minor_units: 2 },
    { key: 'USD', label: 'US Dollar', minor_units: 2 },
  ],
};
const travelCardKey = 'existing:9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';
const reconciledImport = {
  ...previewedImport,
  balance_decisions: [
    { account_key: travelCardKey, real_balance: '-480.00', base_currency_amount: null },
  ],
  preview: {
    ...readyPreview,
    adjustment_count: 1,
    balances: readyPreview.balances.map((balance) => ({
      ...balance,
      balance_after: '-480.00',
      balance_change: '-395.00',
      real_balance: '-480.00',
      adjustment_amount: '17.00',
      adjustment_base_currency_amount: '14.68',
    })),
  },
} satisfies components['schemas']['TransactionImport'];

test('shows a saved real balance, its adjustment and no form for a deleted account', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...reconciledImport,
        preview: {
          ...reconciledImport.preview,
          balances: [
            ...reconciledImport.preview.balances,
            ...readyPreview.balances.map((balance) => ({
              ...balance,
              account_id: '5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f',
              account_key: 'existing:5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f',
              name: 'Old savings',
              is_active: false,
            })),
          ],
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // assert
  expect(await screen.findByRole('textbox', { name: 'Real balance · USD' })).toHaveValue('-480.00');
  expect(screen.getByRole('button', { name: 'Reconcile Travel card' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  expect(screen.getByText('Adjustment +$17.00')).toBeVisible();
  expect(screen.getByText(/Adjustments are dated 29\.11\.2026\./)).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Reconcile Old savings' })).toBeNull();
  const summary = screen.getByRole('region', { name: 'Preview' });
  expect(within(summary).getByText('Balance adjustments').nextSibling).toHaveTextContent('1');
  expect(
    within(summary).getByText(
      'Check the adjustment and the resulting balance. Nothing is written until you confirm.',
    ),
  ).toBeVisible();
  expect(within(summary).getByRole('button', { name: 'Confirm import' })).toBeEnabled();
});

test('shows the adjustment of a typed balance before it is saved', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(previewedImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  const disclosure = await screen.findByRole('button', { name: 'Reconcile Travel card' });
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  await user.click(disclosure);

  // act
  await user.type(screen.getByRole('textbox', { name: 'Real balance · USD' }), '-500');

  // assert
  expect(screen.getByText('Adjustment -$3.00')).toBeVisible();
  expect(screen.getByText('Run Preview again to check the new balance.')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save balances and preview' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
});

test.each([
  {
    typed: '-490',
    balances: [{ account_key: travelCardKey, real_balance: '-490.00', base_currency_amount: null }],
  },
  {
    typed: '0',
    balances: [{ account_key: travelCardKey, real_balance: '0.00', base_currency_amount: null }],
  },
  { typed: '', balances: [] },
])(
  'saves the real balance "$typed" with the other decisions and previews again',
  async ({ typed, balances }) => {
    // arrange
    const user = userEvent.setup();
    const requests: unknown[] = [];
    server.use(
      http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
      http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
      http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(reconciledImport)),
      http.get('http://localhost/api/dictionaries/accounting', () =>
        HttpResponse.json(reconciliationDictionaries),
      ),
      http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
        requests.push(await request.json());
        return HttpResponse.json({ ...reconciledImport, preview: null });
      }),
      http.post(`${importUrl}/${firstImport.id}/preview`, () => {
        requests.push('preview');
        return HttpResponse.json({ ...reconciledImport, status: 'PREVIEWING', preview: null });
      }),
    );
    render(<Component />, {
      initialEntries: [`/import?import=${firstImport.id}&step=preview`],
    });
    const field = await screen.findByRole('textbox', { name: 'Real balance · USD' });
    await user.clear(field);
    if (typed !== '') {
      await user.type(field, typed);
    }

    // act
    await user.click(screen.getByRole('button', { name: 'Save balances and preview' }));

    // assert
    await waitFor(() => {
      expect(requests).toEqual([{ entities: [], duplicates: [], balances }, 'preview']);
    });
  },
);

test.each([
  { baseAmount: '', baseCurrencyAmount: undefined },
  { baseAmount: '14.68', baseCurrencyAmount: '14.68' },
])(
  'asks for the value of an adjustment without a rate: "$baseAmount"',
  async ({ baseAmount, baseCurrencyAmount }) => {
    // arrange
    const user = userEvent.setup();
    const requests: unknown[] = [];
    server.use(
      http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
      http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
      http.get(`${importUrl}/${firstImport.id}`, () =>
        HttpResponse.json({
          ...previewedImport,
          preview: {
            ...readyPreview,
            balances: readyPreview.balances.map((balance) => ({
              ...balance,
              needs_base_currency_amount: true,
            })),
          },
        } satisfies components['schemas']['TransactionImport']),
      ),
      http.get('http://localhost/api/dictionaries/accounting', () =>
        HttpResponse.json(reconciliationDictionaries),
      ),
      http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
        requests.push(await request.json());
        return HttpResponse.json({ ...previewedImport, preview: null });
      }),
      http.post(`${importUrl}/${firstImport.id}/preview`, () => {
        requests.push('preview');
        return HttpResponse.json({ ...previewedImport, status: 'PREVIEWING', preview: null });
      }),
    );
    render(<Component />, {
      initialEntries: [`/import?import=${firstImport.id}&step=preview`],
    });
    await user.click(await screen.findByRole('button', { name: 'Reconcile Travel card' }));
    await user.type(screen.getByRole('textbox', { name: 'Real balance · USD' }), '-480');
    expect(
      screen.getByText(
        'Travel card has no rate on this date. Enter what this adjustment is worth in EUR, not the whole balance.',
      ),
    ).toBeVisible();
    if (baseAmount !== '') {
      await user.type(screen.getByRole('textbox', { name: 'Adjustment value · EUR' }), baseAmount);
    }

    // act
    await user.click(screen.getByRole('button', { name: 'Save balances and preview' }));

    // assert
    if (baseCurrencyAmount === undefined) {
      expect(await screen.findByText('Enter the positive value of the adjustment.')).toBeVisible();
      expect(screen.getByRole('textbox', { name: 'Real balance · USD' })).toHaveValue('-480.00');
      expect(requests).toEqual([]);
    } else {
      await waitFor(() => {
        expect(requests).toEqual([
          {
            entities: [],
            duplicates: [],
            balances: [
              {
                account_key: travelCardKey,
                real_balance: '-480.00',
                base_currency_amount: baseCurrencyAmount,
              },
            ],
          },
          'preview',
        ]);
      });
    }
  },
);

test('keeps the typed balance and does not preview when saving it fails', async () => {
  // arrange
  const user = userEvent.setup();
  const requests: string[] = [];
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(previewedImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, () =>
      HttpResponse.json(
        { error_code: 'IMPORT_DECISIONS_INVALID', message: 'The account is no longer in Preview.' },
        { status: 422 },
      ),
    ),
    http.post(`${importUrl}/${firstImport.id}/preview`, () => {
      requests.push('preview');
      return HttpResponse.json({ ...previewedImport, status: 'PREVIEWING', preview: null });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  await user.click(await screen.findByRole('button', { name: 'Reconcile Travel card' }));
  await user.type(screen.getByRole('textbox', { name: 'Real balance · USD' }), '-480');

  // act
  await user.click(screen.getByRole('button', { name: 'Save balances and preview' }));

  // assert
  expect(
    await screen.findByText('The balances were not saved: The account is no longer in Preview.'),
  ).toBeVisible();
  expect(screen.getByRole('textbox', { name: 'Real balance · USD' })).toHaveValue('-480.00');
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();
  expect(requests).toEqual([]);
});

test('treats a balance typed back to its saved value as unchanged', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () => HttpResponse.json(reconciledImport)),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  const field = await screen.findByRole('textbox', { name: 'Real balance · USD' });
  await user.clear(field);
  await user.type(field, '-490');
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeDisabled();

  // act
  await user.clear(field);
  await user.type(field, '-480');

  // assert
  expect(screen.queryByRole('button', { name: 'Save balances and preview' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Confirm import' })).toBeEnabled();
});

test('drops a saved balance of an account that left Preview', async () => {
  // arrange
  const user = userEvent.setup();
  const requests: unknown[] = [];
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        balance_decisions: [
          {
            account_key: 'existing:5d6e7f80-9a1b-4c2d-8e3f-4a5b6c7d8e9f',
            real_balance: '10.00',
            base_currency_amount: null,
          },
        ],
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
    http.put(`${importUrl}/${firstImport.id}/decisions`, async ({ request }) => {
      requests.push(await request.json());
      return HttpResponse.json({ ...previewedImport, preview: null });
    }),
    http.post(`${importUrl}/${firstImport.id}/preview`, () => {
      requests.push('preview');
      return HttpResponse.json({ ...previewedImport, status: 'PREVIEWING', preview: null });
    }),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // act
  await user.click(await screen.findByRole('button', { name: 'Save balances and preview' }));

  // assert
  await waitFor(() => {
    expect(requests).toEqual([{ entities: [], duplicates: [], balances: [] }, 'preview']);
  });
});

test('opens a collapsed reconciliation that has an error', async () => {
  // arrange
  const user = userEvent.setup();
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({
        ...previewedImport,
        preview: {
          ...readyPreview,
          balances: readyPreview.balances.map((balance) => ({
            ...balance,
            needs_base_currency_amount: true,
          })),
        },
      } satisfies components['schemas']['TransactionImport']),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
  );
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });
  const disclosure = await screen.findByRole('button', { name: 'Reconcile Travel card' });
  await user.click(disclosure);
  await user.type(screen.getByRole('textbox', { name: 'Real balance · USD' }), '-480');
  await user.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');

  // act
  await user.click(screen.getByRole('button', { name: 'Save balances and preview' }));

  // assert
  expect(await screen.findByText('Enter the positive value of the adjustment.')).toBeVisible();
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
});

test('offers to load the duplicates again when they fail to load', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/user/me', () => HttpResponse.json(signedInUser)),
    http.get(`${importUrl}/current`, () => new HttpResponse(null, { status: 404 })),
    http.get(`${importUrl}/${firstImport.id}`, () =>
      HttpResponse.json({ ...previewedImport, duplicate_row_count: 1 }),
    ),
    http.get('http://localhost/api/dictionaries/accounting', () =>
      HttpResponse.json(reconciliationDictionaries),
    ),
    http.get(`${importUrl}/${firstImport.id}/rows`, () =>
      HttpResponse.json({ error_code: 'INTERNAL', message: 'Failed' }, { status: 500 }),
    ),
  );

  // act
  render(<Component />, {
    initialEntries: [`/import?import=${firstImport.id}&step=preview`],
  });

  // assert
  expect(await screen.findByText('The possible duplicates could not be loaded.')).toBeVisible();
});
