export const LOCALE = 'en-US';

export type CurrencyMinorUnits = Readonly<Record<string, number>>;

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
  maximumSignificantDigits,
}: Readonly<{
  amount: number;
  currency: string;
  minorUnits: number;
  signDisplay?: Intl.NumberFormatOptions['signDisplay'];
  trailingZeroDisplay?: Intl.NumberFormatOptions['trailingZeroDisplay'];
  maximumSignificantDigits?: Intl.NumberFormatOptions['maximumSignificantDigits'];
}>): string {
  const money = new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: minorUnits,
    maximumFractionDigits: minorUnits,
    signDisplay,
    trailingZeroDisplay,
    maximumSignificantDigits,
  }).format(amount);
  return money;
}

const RATE_FORMAT = new Intl.NumberFormat(LOCALE, {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
});

export function formatRate(rate: number): string {
  const rateText = RATE_FORMAT.format(rate);
  return rateText;
}
