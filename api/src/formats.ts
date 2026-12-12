const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

// ---------------------------------------------------------------------------
// Dates. Handled as text, so the time zone cannot shift them.
// ---------------------------------------------------------------------------

export function parseDate(text: string): string | null {
  const value = text.trim();

  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return toIsoDate(iso[1], iso[2], iso[3]);

  const short = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (short) return toIsoDate(short[3], short[1], short[2]);

  const long = /^([a-z]+)\s+(\d{1,2}),\s*(\d{4})$/i.exec(value);
  if (!long) return null;
  const month = MONTHS.findIndex((name) => name.toLowerCase() === long[1]?.toLowerCase()) + 1;
  return toIsoDate(long[3], String(month), long[2]);
}

function toIsoDate(year = '', month = '', day = ''): string | null {
  // A year such as 0226 is a typing mistake.
  if (!/^[12]/.test(year)) return null;
  if (Number(month) < 1 || Number(month) > 12) return null;
  // Day 0 of the next month is the last day of this one.
  const lastDay = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  if (Number(day) < 1 || Number(day) > lastDay) return null;
  return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
}

/** July 13, 2026 */
export function formatLongDate(iso: string): string {
  const { year, month, day } = splitIsoDate(iso);
  return `${MONTHS[Number(month) - 1]} ${Number(day)}, ${year}`;
}

/** 07/13/2026 */
export function formatShortDate(iso: string): string {
  const { year, month, day } = splitIsoDate(iso);
  return `${month}/${day}/${year}`;
}

function splitIsoDate(iso: string) {
  if (parseDate(iso) !== iso) throw new Error(`Not an ISO date: ${iso}`);
  return { year: iso.slice(0, 4), month: iso.slice(5, 7), day: iso.slice(8, 10) };
}

// ---------------------------------------------------------------------------
// Numbers in words
// ---------------------------------------------------------------------------

const UP_TO_NINETEEN = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

/** Every word a written number can contain, in lower case. */
export const NUMBER_WORDS = [...UP_TO_NINETEEN, ...TENS.filter(Boolean), 'hundred', 'thousand', 'million', 'billion'];

/** Whole numbers from zero up to, but not including, one billion. */
function inWords(number: number): string {
  if (number < 20) return UP_TO_NINETEEN[number] ?? '';
  if (number < 100) return joinWords(TENS[Math.floor(number / 10)] ?? '', '-', number % 10);
  if (number < 1_000) return joinWords(`${inWords(Math.floor(number / 100))} hundred`, ' ', number % 100);
  if (number < 1_000_000) return joinWords(`${inWords(Math.floor(number / 1_000))} thousand`, ' ', number % 1_000);
  return joinWords(`${inWords(Math.floor(number / 1_000_000))} million`, ' ', number % 1_000_000);
}

function joinWords(start: string, separator: string, rest: number): string {
  return rest === 0 ? start : `${start}${separator}${inWords(rest)}`;
}

// ---------------------------------------------------------------------------
// Amounts, in whole cents
// ---------------------------------------------------------------------------

const ONE_BILLION_DOLLARS = 100_000_000_000;

export function parseAmount(text: string): number | null {
  const match = /^\$?(0|[1-9]\d*|[1-9]\d{0,2}(?:,\d{3})+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const [, dollars = '', cents = ''] = match;
  // Joining the digits avoids floating-point multiplication.
  const total = Number(dollars.replaceAll(',', '') + cents.padEnd(2, '0'));
  return total > 0 && total < ONE_BILLION_DOLLARS ? total : null;
}

/** $638,000.00 */
export function formatAmount(cents: number): string {
  return `$${wholeDollars(cents).toLocaleString('en-US')}.${centsPart(cents)}`;
}

/** Six Hundred Thirty-Eight Thousand and 00/100 Dollars */
export function amountInWords(cents: number): string {
  const words = inWords(wholeDollars(cents)).replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
  return `${words} and ${centsPart(cents)}/100 Dollars`;
}

const wholeDollars = (cents: number) => Math.floor(cents / 100);
const centsPart = (cents: number) => String(cents % 100).padStart(2, '0');

// ---------------------------------------------------------------------------
// Retainage, in whole percentages
// ---------------------------------------------------------------------------

export function parsePercent(text: string): number | null {
  const value = text.trim().toLowerCase();
  const match = /^(0|[1-9]\d{0,2})%?$/.exec(value) ?? /\((\d{1,3})%\)$/.exec(value);
  if (!match) return null;
  const percent = Number(match[1]);
  if (percent > 100) return null;
  // In "five percent (5%)" the words and the figure must agree.
  if (value.includes('(') && value !== formatRetainage(percent)) return null;
  return percent;
}

/** five percent (5%) */
export function formatRetainage(percent: number): string {
  return `${inWords(percent)} percent (${percent}%)`;
}
