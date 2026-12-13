import { catalog } from '../catalog/catalog.ts';
import {
  amountInWords, formatAmount, formatLongDate, formatRetainage, formatShortDate,
  NUMBER_WORDS, parseAmount, parseDate, parsePercent,
} from './formats.ts';
import type { Contract } from './reader.ts';

export type Form = 'exact' | 'uppercase' | 'shortDate' | 'words';

export interface Place {
  part: string;
  index: number;
  start: number;
  end: number;
  text: string;
  form: Form;
}

interface Pattern {
  form: Form;
  regex: RegExp;
}

const codesOfType = (wanted: string) => catalog.filter(({ type }) => type === wanted).map(({ code }) => code);
const TEXT_FIELDS = codesOfType('text');
const DATES = codesOfType('date');
const SIGNER_TITLES = ['buying_company_default_signer_title', 'selling_company_default_signer_title'];

const NUMBER_WORD = `(?:${NUMBER_WORDS.join('|')})`;
// What can stand between the words of one number. Amounts can also have commas. Percentages
// cannot, because in "for months one through six, five percent (5%)" the comma starts something new.
const IN_AMOUNT = '(?:-|\\s*,\\s*|\\s+)(?:and\\s+)?';
const IN_PERCENTAGE = '(?:-|\\s+)(?:and\\s+)?';

/** Every place where the contract shows this value, in reading order within each part. */
export function findPlaces(contract: Contract, code: string, sourceText: string): Place[] {
  return search(contract, patternsFor(code, sourceText.trim()));
}

/**
 * Places with the same text in a letter case that findPlaces does not find, such as the name in the
 * body when it was copied in capitals. A signer title fills its line, so there it finds all or nothing.
 */
export function findOtherCases(contract: Contract, code: string, sourceText: string): Place[] {
  const value = sourceText.trim();
  const isText = catalog.some((field) => field.code === code && ['text', 'long_text', 'address'].includes(field.type));
  if (value === '' || !isText || SIGNER_TITLES.includes(code)) return [];
  const found = findPlaces(contract, code, value);
  return search(contract, [{ form: 'exact', regex: wholeValue(value, { anyCase: true }) }]).filter((place) =>
    !found.some(({ part, index, start }) => part === place.part && index === place.index && start === place.start));
}

function search(contract: Contract, patterns: Pattern[]): Place[] {
  return contract.paragraphs.flatMap(({ part, index, text }) =>
    patterns
      .flatMap(({ form, regex }) =>
        [...text.matchAll(regex)].map((match) => {
          const start = match.index;
          return { part, index, start, end: start + match[0].length, text: match[0], form };
        }),
      )
      .sort((a, b) => a.start - b.start),
  );
}

function patternsFor(code: string, value: string): Pattern[] {
  if (value === '') return [];
  const exact: Pattern = { form: 'exact', regex: wholeValue(value) };

  if (TEXT_FIELDS.includes(code)) {
    const regexFor = SIGNER_TITLES.includes(code) ? signerTitle : wholeValue;
    const uppercase = value.toUpperCase();
    const patterns: Pattern[] = [{ form: 'exact', regex: regexFor(value) }];
    if (uppercase !== value) patterns.push({ form: 'uppercase', regex: regexFor(uppercase) });
    return patterns;
  }
  // Any date form as the source finds both, so the other one is never left behind.
  if (DATES.includes(code)) {
    const date = parseDate(value);
    if (date === null) return [];
    const [long, short] = [formatLongDate(date), formatShortDate(date)];
    const patterns: Pattern[] = [
      { form: 'exact', regex: wholeValue(long) },
      { form: 'shortDate', regex: wholeValue(short) },
    ];
    // Another accepted form, such as 3/9/2026, is only searched when it was copied.
    return value === long || value === short ? patterns : [...patterns, exact];
  }
  // A partial source such as "$412,750" would find the words but miss the figures.
  if (code === 'scope_amount') {
    const cents = parseAmount(value);
    if (cents === null || formatAmount(cents) !== value) return [];
    return [exact, { form: 'words', regex: writtenNumber(amountInWords(cents), IN_AMOUNT) }];
  }
  if (code === 'scope_retainage_percentage') {
    const percent = parsePercent(value);
    if (percent === null || formatRetainage(percent) !== value) return [];
    return [{ form: 'exact', regex: writtenNumber(value, IN_PERCENTAGE) }];
  }
  return [exact];
}

const escape = (value: string) => value.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** "President" is also inside "Vice President of Operations", so a title must fill its line. */
const signerTitle = (value: string) => new RegExp(`(?<=^Title: )${escape(value)}$`, 'gu');

/** Matches the value only when it is not part of a longer word, code or number. */
function wholeValue(value: string, { anyCase = false } = {}): RegExp {
  const beforeNumber = /^\d/.test(value) ? '(?<!\\d[.,])' : '';
  const afterNumber = /\d$/.test(value) ? '(?![.,]\\d)' : '';
  const before = `(?<![\\p{L}\\p{M}\\p{N}][-‐‑]?)${beforeNumber}`;
  const after = `(?![-‐‑]?[\\p{L}\\p{M}\\p{N}])${afterNumber}`;
  return new RegExp(before + escape(value) + after, anyCase ? 'giu' : 'gu');
}

/** Like wholeValue, but "Five Hundred" also does not match inside "One Thousand, Five Hundred". */
function writtenNumber(value: string, separator: string): RegExp {
  return new RegExp(`(?<!\\b(?i:${NUMBER_WORD}${separator}))${wholeValue(value).source}`, 'gu');
}

// ---------------------------------------------------------------------------
// Words and figures that disagree
// ---------------------------------------------------------------------------

/** Reports a source contract whose words and figures disagree, so no template is made from it. */
export function findMismatch(
  contract: Contract,
  code: string,
  sourceText: string,
): 'AMOUNT_MISMATCH' | 'RETAINAGE_MISMATCH' | null {
  if (code === 'scope_amount' && hasAmountMismatch(contract, sourceText)) return 'AMOUNT_MISMATCH';
  if (code === 'scope_retainage_percentage' && hasRetainageMismatch(contract, sourceText)) return 'RETAINAGE_MISMATCH';
  return null;
}

/**
 * Looks for wrong figures beside the right words, then for amounts in words that are not a found
 * place. Those count in a paragraph that also has the figures. If no words match anywhere, they
 * also count in paragraphs without any figures, because words and figures can be in separate
 * table cells.
 */
function hasAmountMismatch(contract: Contract, sourceText: string): boolean {
  const places = findPlaces(contract, 'scope_amount', sourceText);
  const textAt = (place: Place) =>
    contract.paragraphs.find(({ part, index }) => part === place.part && index === place.index)?.text ?? '';
  if (places.some((place) => place.form === 'words' && hasOtherFiguresBeside(textAt(place), place, sourceText))) return true;
  if (!places.some(({ form }) => form === 'exact')) return false;
  const hasWords = places.some(({ form }) => form === 'words');

  return contract.paragraphs.some(({ part, index, text }) => {
    const here = places.filter((place) => place.part === part && place.index === index);
    const isRelevant = here.some(({ form }) => form === 'exact') || (!hasWords && figuresIn(text).length === 0);
    return isRelevant && amountsInWords(text).some((amount) => {
      const isPlace = here.some(({ form, start }) => form === 'words' && start === amount.start);
      return !isPlace && !hasOwnFigures(text, amount, sourceText.trim());
    });
  });
}

/** Compares in cents, so "$412,750" beside the words for $412,750.00 is right. */
function hasOtherFiguresBeside(text: string, words: Place, sourceText: string): boolean {
  const textBefore = text.slice(0, words.start);
  const before = AFTER_FIGURES.exec(textBefore)?.[1];
  const after = THEN_FIGURES.exec(text.slice(words.end))?.[1];
  // Brackets show which figures belong to the words: "$5.00 (words)" or "words ($5.00)".
  let beside = [before, after];
  if (before && /\(\s*$/.test(textBefore)) beside = [before];
  else if (after && /^\s*\(/.test(text.slice(words.end))) beside = [after];

  const amounts = beside.filter((figures) => figures !== undefined).map(parseAmount);
  return amounts.length > 0 && !amounts.includes(parseAmount(sourceText));
}

interface Span {
  start: number;
  end: number;
  text: string;
}

const spans = (text: string, regex: RegExp): Span[] =>
  [...text.matchAll(regex)].map((match) => ({ start: match.index, end: match.index + match[0].length, text: match[0] }));

const FIGURES = String.raw`\$\d+(?:,\d{3})*(?:\.\d+)?`;
const figuresIn = (text: string) => spans(text, new RegExp(FIGURES, 'g'));

const WRITTEN_AMOUNT = new RegExp(`\\b${NUMBER_WORD}(?:${IN_AMOUNT}${NUMBER_WORD})*\\b`, 'gi');
const CURRENCY = String.raw`(?:(?:[\s,]+(?:(?:and|&)\s+)?(?:\d{1,2}|no|xx))?\s*/100|[\s,]+(?:U\.?S\.?\s+|United\s+States\s+)?dollars\b)`;
const THEN_CURRENCY = new RegExp(`^${CURRENCY}`, 'i');
// One unknown word in between, as in "Seven Hundred Fivty and 00/100 Dollars".
const THEN_TYPO_AND_CURRENCY = new RegExp(`^[\\s-]+\\p{L}+${CURRENCY}`, 'iu');
const THEN_FIGURES = new RegExp(String.raw`^[^\p{L}\d$.]*(?:USD?|U\.S\.)?\s*(${FIGURES})`, 'iu');
const AFTER_FIGURES = new RegExp(String.raw`(${FIGURES})[\s,:;(–—-]*$`);

/** Numbers in words that are amounts of money, not counts such as "thirty (30) days" or "Phase One". */
function amountsInWords(text: string): Span[] {
  return spans(text, WRITTEN_AMOUNT).filter(({ start, end, text: words }) => {
    const rest = text.slice(end);
    if (THEN_CURRENCY.test(rest)) return true;
    // Without "Dollars" or "/100", only a large number next to figures is clearly an amount.
    if (!/hundred|thousand|million|billion/i.test(words)) return false;
    return THEN_TYPO_AND_CURRENCY.test(rest) || THEN_FIGURES.test(rest) || AFTER_FIGURES.test(text.slice(0, start));
  });
}

/** True for another amount, such as "One Million and 00/100 Dollars ($1,000,000.00)". */
function hasOwnFigures(text: string, words: Span, sourceText: string): boolean {
  const figures = figuresIn(text);
  const nearest = [figures.findLast(({ end }) => end <= words.start), figures.find(({ start }) => start >= words.end)];
  return nearest.some((item) => {
    const cents = item && item.text !== sourceText ? parseAmount(item.text) : null;
    return cents !== null && plainWords(amountInWords(cents).split(' and ')[0] ?? '') === plainWords(words.text);
  });
}

/** Ignores differences in case, commas, hyphens and "and". */
const plainWords = (words: string) => words.toLowerCase().split(/[^a-z]+/).filter((word) => word !== '' && word !== 'and').join(' ');

const WRITTEN_PERCENT = new RegExp(
  `\\b(${NUMBER_WORD}(?:${IN_PERCENTAGE}${NUMBER_WORD})*) percent \\((\\d{1,3})%\\)`, 'gi',
);
const percentInWords = (percent: number) => plainWords(formatRetainage(percent).split(' percent')[0] ?? '');

function hasRetainageMismatch(contract: Contract, sourceText: string): boolean {
  if (disagreeingPercents(sourceText).length > 0) return true;
  const percent = parsePercent(sourceText);
  if (percent === null) return false;
  // Other clauses can have percentages too, so only those that share a number with the source count.
  return contract.paragraphs
    .flatMap(({ text }) => disagreeingPercents(text))
    .some(({ words, figure }) => words === percentInWords(percent) || figure === percent);
}

function disagreeingPercents(text: string): { words: string; figure: number }[] {
  return [...text.matchAll(WRITTEN_PERCENT)]
    .map((match) => ({ words: plainWords(match[1] ?? ''), figure: Number(match[2]) }))
    .filter(({ words, figure }) => words !== percentInWords(figure));
}
