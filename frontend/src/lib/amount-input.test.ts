import { expect, test } from 'vitest';

import {
  editAmountText,
  formatAmountExample,
  formatAmountText,
  readAmountNumber,
  readPlainAmount,
  readSubmittedAmount,
  reformatAmountText,
} from './amount-input';

test.each([
  { change: 'a letter', previousText: '12', text: '12a', caret: 3, isNegativeAllowed: false },
  {
    change: 'a second point',
    previousText: '1.5',
    text: '1.5.',
    caret: 4,
    isNegativeAllowed: false,
  },
  {
    change: 'a minus of an amount',
    previousText: '',
    text: '-',
    caret: 1,
    isNegativeAllowed: false,
  },
  {
    change: 'a minus after a digit',
    previousText: '5',
    text: '5-',
    caret: 2,
    isNegativeAllowed: true,
  },
])('refuses $change', ({ previousText, text, caret, isNegativeAllowed }) => {
  // act
  const editedText = editAmountText({
    previousText,
    text,
    caret,
    isForwardDelete: false,
    isNegativeAllowed,
    minorUnits: 2,
  });

  // assert
  expect(editedText).toBeUndefined();
});

test.each([
  {
    change: 'a typed comma',
    previousText: '1,234',
    text: '1,234,',
    caret: 6,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '1,234.', caret: 6 },
  },
  {
    change: 'a fourth integer digit',
    previousText: '123',
    text: '1234',
    caret: 4,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '1,234', caret: 5 },
  },
  {
    change: 'a digit typed in the middle',
    previousText: '1,234',
    text: '1,2534',
    caret: 4,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '12,534', caret: 4 },
  },
  {
    change: 'a pasted grouped amount',
    previousText: '',
    text: '1,234,567.8',
    caret: 11,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '1,234,567.8', caret: 11 },
  },
  {
    change: 'a pasted amount with a decimal comma',
    previousText: '',
    text: '12,5',
    caret: 4,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '12.5', caret: 4 },
  },
  {
    change: 'a leading minus of a balance',
    previousText: '',
    text: '-',
    caret: 1,
    isForwardDelete: false,
    isNegativeAllowed: true,
    edited: { text: '-', caret: 1 },
  },
  {
    change: 'a separator deleted backwards',
    previousText: '1,234',
    text: '1234',
    caret: 1,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '234', caret: 0 },
  },
  {
    change: 'a separator deleted forwards',
    previousText: '1,234',
    text: '1234',
    caret: 1,
    isForwardDelete: true,
    isNegativeAllowed: false,
    edited: { text: '134', caret: 1 },
  },
  {
    change: 'a digit after a zero',
    previousText: '0',
    text: '05',
    caret: 2,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '5', caret: 1 },
  },
  {
    change: 'a digit after zeros of a balance',
    previousText: '-00',
    text: '-001',
    caret: 4,
    isForwardDelete: false,
    isNegativeAllowed: true,
    edited: { text: '-1', caret: 2 },
  },
  {
    change: 'a point after a zero',
    previousText: '0',
    text: '0.',
    caret: 2,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '0.', caret: 2 },
  },
  {
    change: 'a deleted digit before zeros',
    previousText: '1,000,000',
    text: ',000,000',
    caret: 0,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '000,000', caret: 0 },
  },
  {
    change: 'a separator deleted before zeros',
    previousText: '1,000',
    text: '1000',
    caret: 1,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '000', caret: 0 },
  },
  {
    change: 'a deleted digit',
    previousText: '1,234',
    text: '1,23',
    caret: 4,
    isForwardDelete: false,
    isNegativeAllowed: false,
    edited: { text: '123', caret: 3 },
  },
])(
  'accepts $change and groups the digits',
  ({ previousText, text, caret, isForwardDelete, isNegativeAllowed, edited }) => {
    // act
    const editedText = editAmountText({
      previousText,
      text,
      caret,
      isForwardDelete,
      isNegativeAllowed,
      minorUnits: 2,
    });

    // assert
    expect(editedText).toEqual(edited);
  },
);

test.each([
  { plainAmount: '', minorUnits: 2, text: '' },
  { plainAmount: '-', minorUnits: 2, text: '-' },
  { plainAmount: '1234567', minorUnits: 2, text: '1,234,567.00' },
  { plainAmount: '1234.5', minorUnits: 2, text: '1,234.50' },
  { plainAmount: '.5', minorUnits: 2, text: '0.50' },
  { plainAmount: '-1234.', minorUnits: 2, text: '-1,234.00' },
  { plainAmount: '1234.500', minorUnits: 2, text: '1,234.50' },
  { plainAmount: '1234.505', minorUnits: 2, text: '1,234.505' },
  { plainAmount: '1234567', minorUnits: 0, text: '1,234,567' },
  { plainAmount: '1234.', minorUnits: 0, text: '1,234' },
  { plainAmount: '1234.00', minorUnits: 0, text: '1,234' },
  { plainAmount: '1234.5', minorUnits: 0, text: '1,234.5' },
  { plainAmount: '1234.5', minorUnits: 3, text: '1,234.500' },
  { plainAmount: '.125', minorUnits: 3, text: '0.125' },
])(
  'formats $plainAmount with $minorUnits decimals as $text',
  ({ plainAmount, minorUnits, text }) => {
    // act
    const amountText = formatAmountText({ plainAmount, minorUnits });

    // assert
    expect(amountText).toBe(text);
  },
);

test.each([
  { text: ' 1,234,567.89 ', plainAmount: '1234567.89' },
  { text: '-1,234', plainAmount: '-1234' },
])('reads $text as the plain amount $plainAmount', ({ text, plainAmount }) => {
  // act
  const amount = readPlainAmount(text);

  // assert
  expect(amount).toBe(plainAmount);
});

test.each([
  {
    digits: '13 integer digits of an amount',
    previousText: '123,456,789,012',
    text: '123,456,789,0123',
    caret: 16,
    isNegativeAllowed: false,
    minorUnits: 2,
    edited: { text: '1,234,567,890,123', caret: 17 },
  },
  {
    digits: '14 integer digits of an amount',
    previousText: '1,234,567,890,123',
    text: '1,234,567,890,1234',
    caret: 18,
    isNegativeAllowed: false,
    minorUnits: 2,
    edited: undefined,
  },
  {
    digits: '13 integer digits of a balance',
    previousText: '-123,456,789,012',
    text: '-123,456,789,0123',
    caret: 17,
    isNegativeAllowed: true,
    minorUnits: 2,
    edited: { text: '-1,234,567,890,123', caret: 18 },
  },
  {
    digits: '14 integer digits of a balance',
    previousText: '-1,234,567,890,123',
    text: '-1,234,567,890,1234',
    caret: 19,
    isNegativeAllowed: true,
    minorUnits: 2,
    edited: undefined,
  },
  {
    digits: '15 integer digits of a 0-digit currency',
    previousText: '12,345,678,901,234',
    text: '12,345,678,901,2345',
    caret: 19,
    isNegativeAllowed: false,
    minorUnits: 0,
    edited: { text: '123,456,789,012,345', caret: 19 },
  },
  {
    digits: '16 integer digits of a 0-digit currency',
    previousText: '123,456,789,012,345',
    text: '123,456,789,012,3456',
    caret: 20,
    isNegativeAllowed: false,
    minorUnits: 0,
    edited: undefined,
  },
  {
    digits: '12 integer digits of a 3-digit currency',
    previousText: '12,345,678,901',
    text: '12,345,678,9012',
    caret: 15,
    isNegativeAllowed: false,
    minorUnits: 3,
    edited: { text: '123,456,789,012', caret: 15 },
  },
  {
    digits: '13 integer digits of a 3-digit currency',
    previousText: '123,456,789,012',
    text: '123,456,789,0123',
    caret: 16,
    isNegativeAllowed: false,
    minorUnits: 3,
    edited: undefined,
  },
  {
    digits: '2 decimals of a 2-digit currency',
    previousText: '1.2',
    text: '1.25',
    caret: 4,
    isNegativeAllowed: false,
    minorUnits: 2,
    edited: { text: '1.25', caret: 4 },
  },
  {
    digits: '3 decimals of a 2-digit currency',
    previousText: '1.25',
    text: '1.255',
    caret: 5,
    isNegativeAllowed: false,
    minorUnits: 2,
    edited: undefined,
  },
  {
    digits: '3 decimals of a 3-digit currency',
    previousText: '1.25',
    text: '1.255',
    caret: 5,
    isNegativeAllowed: false,
    minorUnits: 3,
    edited: { text: '1.255', caret: 5 },
  },
  {
    digits: '4 decimals of a 3-digit currency',
    previousText: '1.255',
    text: '1.2555',
    caret: 6,
    isNegativeAllowed: false,
    minorUnits: 3,
    edited: undefined,
  },
  {
    digits: 'a fourth integer digit of a 0-digit currency',
    previousText: '123',
    text: '1234',
    caret: 4,
    isNegativeAllowed: false,
    minorUnits: 0,
    edited: { text: '1,234', caret: 5 },
  },
  {
    digits: 'a point of a 0-digit currency',
    previousText: '1,234',
    text: '1,234.',
    caret: 6,
    isNegativeAllowed: false,
    minorUnits: 0,
    edited: undefined,
  },
])(
  'gives $digits the result $edited',
  ({ previousText, text, caret, isNegativeAllowed, minorUnits, edited }) => {
    // act
    const editedText = editAmountText({
      previousText,
      text,
      caret,
      isForwardDelete: false,
      isNegativeAllowed,
      minorUnits,
    });

    // assert
    expect(editedText).toEqual(edited);
  },
);

test.each([
  { text: '', minorUnits: 2, submittedAmount: '' },
  { text: '250.', minorUnits: 2, submittedAmount: '250.00' },
  { text: '.5', minorUnits: 2, submittedAmount: '0.50' },
  { text: '-12.', minorUnits: 2, submittedAmount: '-12.00' },
  { text: '1,234.5', minorUnits: 2, submittedAmount: '1234.50' },
  { text: '1.2.3', minorUnits: 2, submittedAmount: '1.2.3' },
  { text: '1,500.00', minorUnits: 0, submittedAmount: '1500' },
  { text: '1,500.50', minorUnits: 0, submittedAmount: '1500.50' },
  { text: '1.5', minorUnits: 3, submittedAmount: '1.500' },
  { text: '1.2345', minorUnits: 3, submittedAmount: '1.2345' },
])(
  'submits $text with $minorUnits decimals as $submittedAmount',
  ({ text, minorUnits, submittedAmount }) => {
    // act
    const amount = readSubmittedAmount({ amountText: text, minorUnits });

    // assert
    expect(amount).toBe(submittedAmount);
  },
);

test.each([
  { text: '1,234.567', amountNumber: 1234.567 },
  { text: '-12.', amountNumber: -12 },
  { text: '.5', amountNumber: 0.5 },
  { text: '', amountNumber: undefined },
  { text: '-', amountNumber: undefined },
  { text: '.', amountNumber: undefined },
  { text: '1.2.3', amountNumber: undefined },
])('reads $text as the number $amountNumber', ({ text, amountNumber }) => {
  // act
  const amount = readAmountNumber(text);

  // assert
  expect(amount).toBe(amountNumber);
});

test.each([
  {
    change: 'a deleted decimal beyond the minor units',
    previousText: '1,500.25',
    text: '1,500.2',
    caret: 7,
    isNegativeAllowed: false,
    edited: { text: '1,500.2', caret: 7 },
  },
  {
    change: 'a deleted digit before decimals beyond the minor units',
    previousText: '-1,500.25',
    text: '-500.25',
    caret: 1,
    isNegativeAllowed: true,
    edited: { text: '-500.25', caret: 1 },
  },
])(
  'accepts $change of a 0-digit currency',
  ({ previousText, text, caret, isNegativeAllowed, edited }) => {
    // act
    const editedText = editAmountText({
      previousText,
      text,
      caret,
      isForwardDelete: false,
      isNegativeAllowed,
      minorUnits: 0,
    });

    // assert
    expect(editedText).toEqual(edited);
  },
);

test.each([
  { amountText: '1,500.00', minorUnits: 0, reformattedText: '1,500' },
  { amountText: '1,500.25', minorUnits: 0, reformattedText: '1,500.25' },
  { amountText: '1,500', minorUnits: 2, reformattedText: '1,500.00' },
  { amountText: '1,500.25', minorUnits: 3, reformattedText: '1,500.250' },
  { amountText: '', minorUnits: 2, reformattedText: '' },
])(
  'reformats $amountText to $minorUnits decimals as $reformattedText',
  ({ amountText, minorUnits, reformattedText }) => {
    // act
    const text = reformatAmountText({ amountText, minorUnits });

    // assert
    expect(text).toBe(reformattedText);
  },
);

test.each([
  { amount: '42.80', minorUnits: 0, example: '42' },
  { amount: '42.80', minorUnits: 2, example: '42.80' },
  { amount: '42.80', minorUnits: 3, example: '42.800' },
  { amount: '-150.00', minorUnits: 0, example: '-150' },
  { amount: '100', minorUnits: 2, example: '100.00' },
])(
  'gives $amount with $minorUnits decimals as the example $example',
  ({ amount, minorUnits, example }) => {
    // act
    const amountExample = formatAmountExample({ amount, minorUnits });

    // assert
    expect(amountExample).toBe(example);
  },
);
