import { expect, test } from 'vitest';

import { formatMoney, readMinorUnits } from './format-money';

test.each([
  { currency: 'RSD', minorUnits: 2, amount: 204929.17, money: 'RSD 204,929.17' },
  { currency: 'RSD', minorUnits: 2, amount: 204929, money: 'RSD 204,929.00' },
  { currency: 'JPY', minorUnits: 0, amount: 204929.5, money: '¥204,930' },
  { currency: 'JPY', minorUnits: 0, amount: 204929, money: '¥204,929' },
  { currency: 'KWD', minorUnits: 3, amount: 204929.175, money: 'KWD 204,929.175' },
  { currency: 'KWD', minorUnits: 3, amount: 204929.1, money: 'KWD 204,929.100' },
  { currency: 'USD', minorUnits: 2, amount: 204929.17, money: '$204,929.17' },
])(
  'shows $amount $currency with $minorUnits decimals',
  ({ currency, minorUnits, amount, money }) => {
    // act
    const formattedMoney = formatMoney({ amount, currency, minorUnits });

    // assert
    expect(formattedMoney).toBe(money);
  },
);

test.each([
  { currency: 'RSD', minorUnits: 2, amount: 204929, money: 'RSD 204,929' },
  { currency: 'RSD', minorUnits: 2, amount: 204929.1, money: 'RSD 204,929.10' },
  { currency: 'KWD', minorUnits: 3, amount: 204929.1, money: 'KWD 204,929.100' },
])(
  'drops the zeros of a whole amount only: $amount $currency',
  ({ currency, minorUnits, amount, money }) => {
    // act
    const formattedMoney = formatMoney({
      amount,
      currency,
      minorUnits,
      trailingZeroDisplay: 'stripIfInteger',
    });

    // assert
    expect(formattedMoney).toBe(money);
  },
);

test('reads the minor units of a currency', () => {
  // act
  const minorUnits = readMinorUnits({ currencyMinorUnits: { JPY: 0, KWD: 3 }, currency: 'JPY' });

  // assert
  expect(minorUnits).toBe(0);
});

test('refuses a currency without minor units', () => {
  // act / assert
  expect(() => readMinorUnits({ currencyMinorUnits: { JPY: 0 }, currency: 'KWD' })).toThrow(
    'The currency KWD has no minor units.',
  );
});
