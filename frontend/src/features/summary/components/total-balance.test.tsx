import { screen, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { expect, test } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { TotalBalance } from './total-balance';

const currencyMinorUnits = { EUR: 2, GBP: 2, INR: 2, JPY: 0, KWD: 3, USD: 2, VND: 0 };

test('shows the total balance in the base currency', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        has_unvalued_income_costs: false,
        has_unvalued_personal_spending: false,
        month: '2026-10-01',
        total_balance: '13713.25',
        estimated_total_balance: null,
        earned: '2312.00',
        spent: '1046.70',
        left_over: '1265.30',
        unvalued_spent: [],
        estimated_unvalued_spent: null,
        estimate_rates: [],
      } satisfies components['schemas']['Summary']),
    ),
  );

  // act
  render(
    <TotalBalance
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(await screen.findByText('$13,713.25')).toBeInTheDocument();
  expect(screen.getByText('Total balance · USD')).toBeInTheDocument();
  expect(screen.queryByRole('list', { name: 'Applied exchange rates' })).not.toBeInTheDocument();
  expect(
    screen.queryByText('Unknown account rates use public market data.'),
  ).not.toBeInTheDocument();
});

test.each([
  { kind: 'a positive', estimate: '13400.10', text: '≈ $13,400.10' },
  { kind: 'a negative', estimate: '-250.00', text: '≈ -$250.00' },
  { kind: 'a zero', estimate: '0.00', text: '≈ $0.00' },
])('shows $kind estimated total in place of the valued one', async ({ estimate, text }) => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        has_unvalued_income_costs: false,
        has_unvalued_personal_spending: false,
        month: '2026-10-01',
        total_balance: '13713.25',
        estimated_total_balance: estimate,
        earned: '2312.00',
        spent: '1046.70',
        left_over: '1265.30',
        unvalued_spent: [],
        estimated_unvalued_spent: null,
        estimate_rates: [],
      } satisfies components['schemas']['Summary']),
    ),
  );

  // act
  render(
    <TotalBalance
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.queryByText('$13,713.25')).not.toBeInTheDocument();
});

test('shows no total while the summary loads', () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', async () => {
      await delay('infinite');
    }),
  );

  // act
  render(
    <TotalBalance
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(screen.queryByText('Total balance · USD')).not.toBeInTheDocument();
});

test.each([
  {
    rates: [{ currency: 'EUR', rate: '1.08123' }],
    expected: ['1 EUR = $1.08'],
  },
  {
    rates: [
      { currency: 'GBP', rate: '1.27' },
      { currency: 'EUR', rate: '1.08' },
    ],
    expected: ['1 GBP = $1.27', '1 EUR = $1.08'],
  },
  {
    rates: [
      { currency: 'JPY', rate: '0.0067' },
      { currency: 'VND', rate: '0.000039' },
      { currency: 'INR', rate: '0.01' },
    ],
    expected: ['1 USD = ¥149.25', '1 USD = ₫25,641.03', '1 USD = ₹100.00'],
  },
  {
    rates: [
      { currency: 'CHF', rate: '1' },
      { currency: 'GBP', rate: '0.9999' },
    ],
    expected: ['1 CHF = $1.00', '1 USD = £1.00'],
  },
  {
    rates: [
      { currency: 'XAU', rate: '0' },
      { currency: 'EUR', rate: '1.08' },
    ],
    expected: ['1 EUR = $1.08'],
  },
])(
  'shows the applied rates in API order with a source disclaimer ($expected)',
  async ({ rates, expected }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          has_unvalued_income_costs: false,
          has_unvalued_personal_spending: false,
          month: '2026-10-01',
          total_balance: '13713.25',
          estimated_total_balance: '13400.10',
          earned: '2312.00',
          spent: '1046.70',
          left_over: '1265.30',
          unvalued_spent: [],
          estimated_unvalued_spent: null,
          estimate_rates: rates,
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <TotalBalance
        baseCurrency="USD"
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    const rateList = await screen.findByRole('list', { name: 'Applied exchange rates' });
    expect(
      within(rateList)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual(expected);
    const notice = screen.getByTitle('Unknown account rates use public market data.');
    expect(notice).toHaveTextContent('Unknown account rates use public market data.');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  },
);

test.each([
  { baseCurrency: 'JPY', total: '2045000', text: '¥2,045,000' },
  { baseCurrency: 'KWD', total: '4201.125', text: 'KWD 4,201.125' },
])(
  'shows the total of a $baseCurrency base with its minor units',
  async ({ baseCurrency, total, text }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          has_unvalued_income_costs: false,
          has_unvalued_personal_spending: false,
          month: '2026-10-01',
          total_balance: total,
          estimated_total_balance: null,
          earned: '0',
          spent: '0',
          left_over: '0',
          unvalued_spent: [],
          estimated_unvalued_spent: null,
          estimate_rates: [],
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <TotalBalance
        baseCurrency={baseCurrency}
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    expect(await screen.findByText(text)).toBeInTheDocument();
  },
);

test.each([
  {
    baseCurrency: 'JPY',
    estimate: '2044999.6',
    currency: 'EUR',
    rate: '150.37',
    estimateText: '≈ ¥2,045,000',
    rateText: '1 EUR = ¥150.37',
  },
  {
    baseCurrency: 'JPY',
    estimate: '2044999.6',
    currency: 'IDR',
    rate: '0.5',
    estimateText: '≈ ¥2,045,000',
    rateText: '1 JPY = Rp 2.00',
  },
  {
    baseCurrency: 'KWD',
    estimate: '4201.1',
    currency: 'EUR',
    rate: '0.3315',
    estimateText: '≈ KWD 4,201.100',
    rateText: '1 KWD = €3.02',
  },
])(
  'shows the estimate of a $baseCurrency base with its minor units and the $currency rate $rate with two decimals',
  async ({ baseCurrency, estimate, currency, rate, estimateText, rateText }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          has_unvalued_income_costs: false,
          has_unvalued_personal_spending: false,
          month: '2026-10-01',
          total_balance: '0',
          estimated_total_balance: estimate,
          earned: '0',
          spent: '0',
          left_over: '0',
          unvalued_spent: [],
          estimated_unvalued_spent: null,
          estimate_rates: [{ currency, rate }],
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <TotalBalance
        baseCurrency={baseCurrency}
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    expect(await screen.findByText(estimateText)).toBeInTheDocument();
    const rateList = screen.getByRole('list', { name: 'Applied exchange rates' });
    expect(within(rateList).getByRole('listitem')).toHaveTextContent(rateText);
  },
);
