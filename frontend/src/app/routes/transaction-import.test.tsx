import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { expect, test } from 'vitest';

import { Component } from '@/app/routes/transaction-import';
import { startSession } from '@/features/auth/api/session';
import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

const importUrl = 'http://localhost/api/accounting/transaction-imports';
const firstImport = {
  id: '3245dc7e-cacd-4b04-9fb0-e51668e4644b',
  status: 'REVIEW',
  file_name: 'transactions.csv',
  file_format: 'CSV',
  row_count: 3,
  error_row_count: 2,
  entities: [],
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
  render(<Component />, { initialEntries: ['/transactions/import'] });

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
    render(<Component />, { initialEntries: ['/transactions/import'] });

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
  render(<Component />, { initialEntries: ['/transactions/import'] });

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
  const { router } = render(<Component />, { initialEntries: ['/transactions/import'] });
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
    initialEntries: [`/transactions/import?import=${firstImport.id}&page=2&errors=true`],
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
    error_row_count: 0,
  } as const;
  let currentImport: components['schemas']['TransactionImport'] = firstImport;
  server.use(
    http.get(`${importUrl}/current`, () => HttpResponse.json(currentImport)),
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
    initialEntries: [`/transactions/import?import=${firstImport.id}&page=2&errors=true`],
  });
  expect(await screen.findByRole('heading', { name: firstImport.file_name })).toBeVisible();

  // act
  await user.upload(
    screen.getByLabelText('Upload another file'),
    new File(['xlsx'], replacement.file_name),
  );

  // assert
  expect(await screen.findByRole('heading', { name: replacement.file_name })).toBeVisible();
  expect(await screen.findByRole('checkbox', { name: 'Only rows with errors' })).not.toBeChecked();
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
  render(<Component />, { initialEntries: ['/transactions/import'] });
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
      initialEntries: [`/transactions/import?import=${importId}&page=${page}&errors=${errors}`],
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
      HttpResponse.json({ ...firstImport, error_row_count: errorRowCount }),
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
  render(<Component />, { initialEntries: ['/transactions/import'] });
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
