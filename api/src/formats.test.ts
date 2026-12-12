import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  amountInWords,
  formatAmount,
  formatLongDate,
  formatRetainage,
  formatShortDate,
  parseAmount,
  parseDate,
  parsePercent,
} from './formats.ts';

// New York is behind UTC and Tokyo is ahead: each one reveals a different off-by-one-day mistake.
describe.each([
  ['UTC', 0],
  ['America/New_York', 240],
  ['Asia/Tokyo', -540],
])('dates in time zone %s', (timeZone, offset) => {
  beforeEach(() => {
    vi.stubEnv('TZ', timeZone);
    expect(new Date(2026, 6, 13).getTimezoneOffset(), 'the time zone is active').toBe(offset);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  test.each([
    ['2026-03-02', 'March 2, 2026', '03/02/2026'],
    ['2026-03-09', 'March 9, 2026', '03/09/2026'],
    ['2026-05-11', 'May 11, 2026', '05/11/2026'],
    ['2026-06-01', 'June 1, 2026', '06/01/2026'],
    ['2026-06-22', 'June 22, 2026', '06/22/2026'],
    ['2026-07-13', 'July 13, 2026', '07/13/2026'],
    ['2026-11-20', 'November 20, 2026', '11/20/2026'],
    ['2027-01-15', 'January 15, 2027', '01/15/2027'],
    ['2028-02-29', 'February 29, 2028', '02/29/2028'],
  ])('%s is "%s" and "%s", and both read back', (iso, long, short) => {
    expect(formatLongDate(iso)).toBe(long);
    expect(formatShortDate(iso)).toBe(short);
    expect([parseDate(iso), parseDate(long), parseDate(short)]).toEqual([iso, iso, iso]);
  });
});

test.each(['7/13/2026', '  July 13, 2026  ', ' 07/13/2026 '])('parseDate accepts "%s"', (text) => {
  expect(parseDate(text)).toBe('2026-07-13');
});

test.each(['', '   ', 'TBD', 'June 2026', 'February 30, 2026', '02/29/2026', '2026-02-30', '13/07/2026', '00/10/2026'])(
  'parseDate refuses "%s"',
  (text) => {
    expect(parseDate(text)).toBeNull();
  },
);

describe('amounts', () => {
  test.each([
    // The three samples, then Bayside
    ['$412,750.00', 41_275_000, 'Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars'],
    ['$1,284,500.00', 128_450_000, 'One Million Two Hundred Eighty-Four Thousand Five Hundred and 00/100 Dollars'],
    ['$956,200.00', 95_620_000, 'Nine Hundred Fifty-Six Thousand Two Hundred and 00/100 Dollars'],
    ['$638,000.00', 63_800_000, 'Six Hundred Thirty-Eight Thousand and 00/100 Dollars'],
    // Cents. 638000.07 * 100 is 63800006.99999999 in floating point
    ['$638,000.07', 63_800_007, 'Six Hundred Thirty-Eight Thousand and 07/100 Dollars'],
    ['$638,000.50', 63_800_050, 'Six Hundred Thirty-Eight Thousand and 50/100 Dollars'],
    // Round numbers, skipped groups and limits
    ['$1,000.00', 100_000, 'One Thousand and 00/100 Dollars'],
    ['$1,001.00', 100_100, 'One Thousand One and 00/100 Dollars'],
    ['$40,000.00', 4_000_000, 'Forty Thousand and 00/100 Dollars'],
    ['$100,000.00', 10_000_000, 'One Hundred Thousand and 00/100 Dollars'],
    ['$111,000.00', 11_100_000, 'One Hundred Eleven Thousand and 00/100 Dollars'],
    ['$1,000,000.00', 100_000_000, 'One Million and 00/100 Dollars'],
    ['$1,015,000.00', 101_500_000, 'One Million Fifteen Thousand and 00/100 Dollars'],
    [
      '$999,999,999.99',
      99_999_999_999,
      'Nine Hundred Ninety-Nine Million Nine Hundred Ninety-Nine Thousand Nine Hundred Ninety-Nine and 99/100 Dollars',
    ],
  ])('%s reads, formats and spells out correctly', (figures, cents, words) => {
    expect(parseAmount(figures)).toBe(cents);
    expect(formatAmount(cents)).toBe(figures);
    expect(amountInWords(cents)).toBe(words);
  });

  test('spells out ten to nineteen', () => {
    const words = Array.from({ length: 10 }, (_, i) => amountInWords((10 + i) * 100_000).split(' ')[0]);

    expect(words).toEqual(
      ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'],
    );
  });

  test.each(['638000', '638,000', '$638,000', '$638,000.00', '  $638,000  '])('parseAmount accepts "%s"', (text) => {
    expect(parseAmount(text)).toBe(63_800_000);
  });

  test('parseAmount reads one decimal as tens of cents', () => {
    expect(parseAmount('638000.5')).toBe(63_800_050);
  });

  test.each([
    '', '   ', '$', 'abc', 'TBD', '$638,0x0', '$1.2.3', '638,00', // unclear
    '0', '$0.00', '-5', '-$638,000', '1000000000', '$1,000,000,000.00', '638000.005', // outside the limits
  ])('parseAmount refuses "%s"', (text) => {
    expect(parseAmount(text)).toBeNull();
  });
});

describe('retainage', () => {
  test.each([
    [0, 'zero percent (0%)'],
    [1, 'one percent (1%)'],
    [5, 'five percent (5%)'],
    [10, 'ten percent (10%)'],
    [12, 'twelve percent (12%)'],
    [20, 'twenty percent (20%)'],
    [21, 'twenty-one percent (21%)'],
    [100, 'one hundred percent (100%)'],
  ])('%i is written "%s" and reads back', (percent, text) => {
    expect(formatRetainage(percent)).toBe(text);
    expect(parsePercent(text)).toBe(percent);
  });

  test.each(['5', '5%', ' 5 ', ' five percent (5%) '])('parsePercent accepts "%s"', (text) => {
    expect(parsePercent(text)).toBe(5);
  });

  test.each(['', '   ', 'abc', '%', '5.5', '5.5%', '-5', '101', 'five percent (10%)'])(
    'parsePercent refuses "%s"',
    (text) => {
      expect(parsePercent(text)).toBeNull();
    },
  );
});
