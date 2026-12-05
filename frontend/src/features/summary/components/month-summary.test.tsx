import { screen, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { components } from '@/lib/api-schema';
import { render } from '@/test/render';
import { server } from '@/test/setup';

import { MonthSummary } from './month-summary';

const currencyMinorUnits = { EUR: 2, JPY: 0, KWD: 3, RSD: 2, USD: 2 };

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 26, 12, 0));
});

afterEach(() => {
  vi.useRealTimers();
});

test('shows what the month earned, spent and left against the days gone', async () => {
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
        spending_by_type: [],
      } satisfies components['schemas']['Summary']),
    ),
  );

  // act
  render(
    <MonthSummary
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  const month = screen.getByRole('region', { name: 'This month' });
  expect(await within(month).findByText('+$2,312.00')).toBeInTheDocument();
  expect(within(month).getAllByText('-$1,046.70')).toHaveLength(2);
  expect(within(month).getByText('$1,265.30')).toBeInTheDocument();
  expect(
    within(month).getByText('45% of the earnings spent, 84% of the month gone'),
  ).toBeInTheDocument();
  expect(within(month).queryByText('Unvalued spending')).not.toBeInTheDocument();
});

test.each([
  {
    name: 'personal spending',
    hasCosts: false,
    hasPersonal: true,
    costs: null,
    personal: '400.00',
    expectedCosts: '-$100.00',
    expectedPersonal: '≈ -$400.00',
    expectedNet: '$400.00',
    expectedSpent: '≈ -$500.00',
    expectedLeft: '≈ $0.00',
    progress: '100%',
  },
  {
    name: 'income costs',
    hasCosts: true,
    hasPersonal: false,
    costs: '200.00',
    personal: null,
    expectedCosts: '≈ -$200.00',
    expectedPersonal: '-$200.00',
    expectedNet: '≈ $300.00',
    expectedSpent: '≈ -$400.00',
    expectedLeft: '≈ $100.00',
    progress: '80%',
  },
  {
    name: 'both purposes with negative left',
    hasCosts: true,
    hasPersonal: true,
    costs: '200.00',
    personal: '400.00',
    expectedCosts: '≈ -$200.00',
    expectedPersonal: '≈ -$400.00',
    expectedNet: '≈ $300.00',
    expectedSpent: '≈ -$600.00',
    expectedLeft: '≈ -$100.00',
    progress: '100%',
  },
  {
    name: 'missing personal rate',
    hasCosts: false,
    hasPersonal: true,
    costs: null,
    personal: null,
    expectedCosts: '-$100.00',
    expectedPersonal: '—',
    expectedNet: '$400.00',
    expectedSpent: '—',
    expectedLeft: '—',
    progress: null,
  },
  {
    name: 'missing income-cost rate',
    hasCosts: true,
    hasPersonal: false,
    costs: null,
    personal: null,
    expectedCosts: '—',
    expectedPersonal: '-$200.00',
    expectedNet: '—',
    expectedSpent: '—',
    expectedLeft: '—',
    progress: null,
  },
  {
    name: 'one missing rate among both purposes',
    hasCosts: true,
    hasPersonal: true,
    costs: null,
    personal: '400.00',
    expectedCosts: '—',
    expectedPersonal: '≈ -$400.00',
    expectedNet: '—',
    expectedSpent: '—',
    expectedLeft: '—',
    progress: null,
  },
  {
    name: 'estimate rounded to zero',
    hasCosts: false,
    hasPersonal: true,
    costs: null,
    personal: '200.00',
    expectedCosts: '-$100.00',
    expectedPersonal: '≈ -$200.00',
    expectedNet: '$400.00',
    expectedSpent: '≈ -$300.00',
    expectedLeft: '≈ $200.00',
    progress: '60%',
  },
])(
  'includes $name in the existing figures and marks only estimates',
  async ({
    hasCosts,
    hasPersonal,
    costs,
    personal,
    expectedCosts,
    expectedPersonal,
    expectedNet,
    expectedSpent,
    expectedLeft,
    progress,
  }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          month: '2026-10-01',
          total_balance: '0.00',
          estimated_total_balance: null,
          earned: '500.00',
          spent: '300.00',
          income_costs: '100.00',
          net_income: '400.00',
          personal_spending: '200.00',
          left_over: '200.00',
          unvalued_spent: [{ currency: 'EUR', amount: '200.00' }],
          estimated_unvalued_spent: null,
          estimate_rates: [],
          has_unvalued_income_costs: hasCosts,
          has_unvalued_personal_spending: hasPersonal,
          estimated_income_costs: costs,
          estimated_personal_spending: personal,
          spending_by_type: [],
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <MonthSummary
        baseCurrency="USD"
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    const month = screen.getByRole('region', { name: 'This month' });
    expect(await within(month).findByText('Gross')).toBeInTheDocument();
    expect(within(month).getByText('Gross').nextElementSibling).toHaveTextContent('+$500.00');
    expect(within(month).getByText('Spent').nextElementSibling).toHaveTextContent(expectedSpent);
    expect(within(month).getByText('Income costs').nextElementSibling).toHaveTextContent(
      expectedCosts,
    );
    expect(within(month).getByText('Net income').nextElementSibling).toHaveTextContent(expectedNet);
    expect(within(month).getByText('Personal spending').nextElementSibling).toHaveTextContent(
      expectedPersonal,
    );
    expect(within(month).getByText('Left').firstElementChild).toHaveTextContent(expectedLeft);
    expect(within(month).queryByText('Unvalued spending')).not.toBeInTheDocument();
    expect(
      within(month).queryByText('Gross, net and spending include valued transactions only.'),
    ).not.toBeInTheDocument();
    if (progress === null) {
      expect(within(month).getByText('Spending progress unavailable')).toBeInTheDocument();
      expect(within(month).queryByText(/of the earnings spent/)).not.toBeInTheDocument();
    } else {
      expect(
        within(month).getByText(`${progress} of the earnings spent, 84% of the month gone`),
      ).toBeInTheDocument();
    }
  },
);

test('shows a negative left over with its minus', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        has_unvalued_income_costs: false,
        has_unvalued_personal_spending: false,
        month: '2026-10-01',
        total_balance: '13713.25',
        estimated_total_balance: null,
        earned: '0.00',
        spent: '200.00',
        left_over: '-200.00',
        unvalued_spent: [],
        estimated_unvalued_spent: null,
        estimate_rates: [],
        spending_by_type: [],
      } satisfies components['schemas']['Summary']),
    ),
  );

  // act
  render(
    <MonthSummary
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(await screen.findAllByText('-$200.00')).toHaveLength(3);
  expect(screen.getAllByText('$0.00')).toHaveLength(3);
  expect(screen.getByText('100% of the earnings spent, 84% of the month gone')).toBeInTheDocument();
});

test('counts no days gone for a month the backend has started before the local today', async () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', () =>
      HttpResponse.json({
        has_unvalued_income_costs: false,
        has_unvalued_personal_spending: false,
        month: '2026-11-01',
        total_balance: '13713.25',
        estimated_total_balance: null,
        earned: '0.00',
        spent: '0.00',
        left_over: '0.00',
        unvalued_spent: [],
        estimated_unvalued_spent: null,
        estimate_rates: [],
        spending_by_type: [],
      } satisfies components['schemas']['Summary']),
    ),
  );

  // act
  render(
    <MonthSummary
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(
    await screen.findByText('0% of the earnings spent, 0% of the month gone'),
  ).toBeInTheDocument();
});

test('shows a busy month while the summary loads', () => {
  // arrange
  server.use(
    http.get('http://localhost/api/accounting/summary', async () => {
      await delay('infinite');
    }),
  );

  // act
  render(
    <MonthSummary
      baseCurrency="USD"
      currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
    />,
  );

  // assert
  expect(screen.getByRole('region', { name: 'This month' })).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByText('Gross')).not.toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'This month' })).toBeInTheDocument();
});

test.each([
  { gross: '5000.00', costs: '1000.00', net: '4000.00', personal: '1600.00', left: '2400.00' },
  { gross: '500.00', costs: '1000.00', net: '-500.00', personal: '1600.00', left: '-2100.00' },
])(
  'shows the API income breakdown for gross $gross without changing the progress calculation',
  async ({ gross, costs, net, personal, left }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          has_unvalued_income_costs: false,
          has_unvalued_personal_spending: false,
          month: '2026-10-01',
          total_balance: '0.00',
          estimated_total_balance: null,
          earned: gross,
          spent: '2600.00',
          left_over: left,
          income_costs: costs,
          net_income: net,
          personal_spending: personal,
          unvalued_spent: [],
          estimated_unvalued_spent: null,
          estimate_rates: [],
          spending_by_type: [],
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <MonthSummary
        baseCurrency="EUR"
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    expect(await screen.findByText('Net income')).toBeInTheDocument();
    expect(screen.getByText(net === '4000.00' ? '€4,000.00' : '-€500.00')).toBeInTheDocument();
    expect(screen.getByText('-€1,000.00')).toBeInTheDocument();
    expect(screen.getByText('-€1,600.00')).toBeInTheDocument();
    expect(screen.getByText('Gross')).toBeInTheDocument();
    expect(
      screen.getByText(
        gross === '5000.00'
          ? '52% of the earnings spent, 84% of the month gone'
          : '100% of the earnings spent, 84% of the month gone',
      ),
    ).toBeInTheDocument();
  },
);

test.each([
  {
    baseCurrency: 'USD',
    gross: '0.30',
    costs: '0.10',
    personal: '0.20',
    expectedZero: '≈ $0.00',
    expectedNet: '≈ $0.20',
  },
  {
    baseCurrency: 'JPY',
    gross: '3',
    costs: '1',
    personal: '2',
    expectedZero: '≈ ¥0',
    expectedNet: '≈ ¥2',
  },
  {
    baseCurrency: 'KWD',
    gross: '0.003',
    costs: '0.001',
    personal: '0.002',
    expectedZero: '≈ KWD 0.000',
    expectedNet: '≈ KWD 0.002',
  },
])(
  'keeps a zero left exact at the minor units of $baseCurrency',
  async ({ baseCurrency, gross, costs, personal, expectedZero, expectedNet }) => {
    // arrange
    server.use(
      http.get('http://localhost/api/accounting/summary', () =>
        HttpResponse.json({
          month: '2026-10-01',
          total_balance: '0',
          estimated_total_balance: null,
          earned: gross,
          spent: '0',
          income_costs: '0',
          personal_spending: '0',
          net_income: gross,
          left_over: gross,
          unvalued_spent: [{ currency: 'EUR', amount: '1' }],
          estimated_unvalued_spent: gross,
          estimate_rates: [],
          has_unvalued_income_costs: true,
          has_unvalued_personal_spending: true,
          estimated_income_costs: costs,
          estimated_personal_spending: personal,
          spending_by_type: [],
        } satisfies components['schemas']['Summary']),
      ),
    );

    // act
    render(
      <MonthSummary
        baseCurrency={baseCurrency}
        currencyMinorUnitsLoad={{ status: 'success', currencyMinorUnits }}
      />,
    );

    // assert
    const month = screen.getByRole('region', { name: 'This month' });
    expect(await within(month).findByText('Net income')).toBeInTheDocument();
    expect(within(month).getByText('Net income').nextElementSibling).toHaveTextContent(expectedNet);
    expect(within(month).getByText('Left').firstElementChild).toHaveTextContent(expectedZero);
    expect(
      within(month).getByText('100% of the earnings spent, 84% of the month gone'),
    ).toBeInTheDocument();
  },
);
