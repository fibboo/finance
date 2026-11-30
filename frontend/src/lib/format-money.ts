export const LOCALE = 'en-US';

export type CurrencyMinorUnits = Readonly<Record<string, number>>;

export type CurrencyMinorUnitsLoad =
  | Readonly<{ status: 'pending' }>
  | Readonly<{ status: 'error'; retry: () => void }>
  | Readonly<{ status: 'success'; currencyMinorUnits: CurrencyMinorUnits }>;

export const CURRENCIES_LOAD_ERROR = "Couldn't load the currencies";

export function readMinorUnits({
  currencyMinorUnits,
  currency,
}: Readonly<{ currencyMinorUnits: CurrencyMinorUnits; currency: string }>): number {
  const minorUnits = currencyMinorUnits[currency];
  if (minorUnits === undefined) {
    throw new Error(`The currency ${currency} has no minor units.`);
  }

  return minorUnits;
}

export function formatMoney({
  amount,
  currency,
  minorUnits,
  signDisplay = 'auto',
  trailingZeroDisplay = 'auto',
}: Readonly<{
  amount: number;
  currency: string;
  minorUnits: number;
  signDisplay?: Intl.NumberFormatOptions['signDisplay'];
  trailingZeroDisplay?: Intl.NumberFormatOptions['trailingZeroDisplay'];
}>): string {
  const money = new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
    signDisplay,
    trailingZeroDisplay,
  }).format(amount);
  return money;
}

const RATE_FRACTION_DIGITS = 4;

const RATE_FORMAT = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: RATE_FRACTION_DIGITS,
  maximumFractionDigits: RATE_FRACTION_DIGITS,
});

export function formatRate(rate: number): string {
  const rateText = RATE_FORMAT.format(rate);
  return rateText;
}

export function formatRateEquation({
  unitCurrency,
  rate,
  rateCurrency,
  fractionDigits = RATE_FRACTION_DIGITS,
}: Readonly<{
  unitCurrency: string;
  rate: number;
  rateCurrency: string;
  fractionDigits?: number;
}>): string {
  const rateText = formatMoney({
    amount: rate,
    currency: rateCurrency,
    minorUnits: fractionDigits,
  });
  const equation = `1 ${unitCurrency} = ${rateText}`;
  return equation;
}
