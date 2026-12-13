import { catalog } from '../catalog/catalog.ts';
import { ContractError } from '../contract/errors.ts';
import { fillText, writeValue, type TemplatePlace } from './filler.ts';
import { findMismatch, findOtherCases, findPlaces, type Place } from '../contract/finder.ts';
import { NUMBER_WORDS, parseDate } from '../contract/formats.ts';
import type { Contract, Paragraph } from '../contract/reader.ts';

// Lines up the uploaded contracts with the first one, the reference: which places belong to which
// field, what the other contracts say there, and where their fixed wording differs.

export type Values = ReadonlyMap<string, string>;

/** A place and every field that has this value here. */
export interface Claim extends Place {
  codes: string[];
}

/** A paragraph with its values replaced by labels. */
export interface Line extends Paragraph {
  places: TemplatePlace[];
}

/** One wording of a paragraph, and the contracts that use it, by position in the upload. */
export interface Variant {
  line: Line;
  contracts: number[];
}

/** Northgate's own details stay in the template as fixed text. Amount in words is a form of the amount. */
export const expectedFields = catalog.filter(
  ({ code }) => !code.startsWith('buying_company_') && code !== 'scope_amount_in_words',
);
export const labelOf = (code: string) => `[${catalog.find((field) => field.code === code)?.label}]`;

const isExpected = (code: string) => expectedFields.some((field) => field.code === code);
const isAt = (a: { part: string; index: number }) => (b: { part: string; index: number }) => a.part === b.part && a.index === b.index;

const SELLER_TITLE = 'selling_company_default_signer_title';
const BUYER_TITLE = 'buying_company_default_signer_title';
const START_DATE = 'project_estimated_start_date';
const END_DATE = 'project_estimated_end_date';

/** Every place of the values, in reading order. When one value is inside another, the longest wins. */
export function claimPlaces(contract: Contract, values: Values): Claim[] {
  const all: Claim[] = [...values].flatMap(([code, value]) =>
    findPlaces(contract, code, value).map((place) => ({ ...place, codes: [code] })),
  );
  // A signer has one title line, so two lines with this title mean that both signers have it.
  const titles = all.filter(({ codes }) => codes.includes(SELLER_TITLE));
  if (titles.length > 1) titles.forEach(({ codes }) => codes.push(BUYER_TITLE));

  const kept: Claim[] = [];
  for (const claim of all.toSorted((a, b) => b.text.length - a.text.length)) {
    const other = kept.find((item) => isAt(item)(claim) && item.start < claim.end && claim.start < item.end);
    if (!other) kept.push(claim);
    else if (other.start === claim.start && other.end === claim.end) other.codes = [...new Set([...other.codes, ...claim.codes])];
  }
  return contract.paragraphs.flatMap((paragraph) => kept.filter(isAt(paragraph)).sort((a, b) => a.start - b.start));
}

/** Replaces each place by the label of its field. Places of Northgate's own fields keep their text. */
export function labelLines(contract: Contract, claims: Claim[], reference?: Line[]): Line[] {
  return contract.paragraphs.map((paragraph) => {
    const { part, index, text } = paragraph;
    const inReference = reference?.find(isAt(paragraph))?.places.map(({ code }) => code) ?? [];
    const places: TemplatePlace[] = [];
    let labelled = '';
    let end = 0;
    for (const claim of claims.filter(isAt(paragraph))) {
      // In another contract, two fields can have the same value where the reference tells them apart.
      const code = claim.codes.find((item) => inReference.includes(item))
        ?? claim.codes.find((item) => !isExpected(item)) ?? claim.codes[0] ?? '';
      if (!isExpected(code)) continue;
      labelled += text.slice(end, claim.start);
      const start = labelled.length;
      labelled += labelOf(code);
      places.push({ part, index, start, end: labelled.length, text: labelOf(code), form: claim.form, code });
      end = claim.end;
    }
    return { part, index, text: labelled + text.slice(end), places };
  });
}

// ---------------------------------------------------------------------------
// Reading the same fields from another contract
// ---------------------------------------------------------------------------

export interface Reading {
  values: Values;
  /** The first value that could not be read safely. It only counts once every answer is given. */
  problem: ContractError | null;
}

/**
 * Reads the value of each field from another contract, at the places of the reference. A value
 * counts only when it can be read in one way and all its places agree.
 */
export function readValues(reference: Contract, claims: Claim[], other: Contract, file: string): Reading {
  const places = claims.filter(({ codes }) => codes.some(isExpected));
  const values = new Map<string, string>();
  let problem: ContractError | null = null;
  // "Electric, LLC, 410 Industrial Parkway" is only clear once the name is known. The second round
  // uses the values of the first, and the last one checks every value against all the others.
  for (let round = 0; round < 3; round++) {
    problem = null;
    for (const { code, label, type } of expectedFields) {
      const own = places.filter(({ codes, form }) => codes.includes(code) && form !== 'words');
      const [first] = own;
      if (!first) continue;
      values.delete(code);
      const found = own.flatMap((claim) => {
        const text = readPlace(reference, places, claim, other, code, values);
        return text === null ? [] : [{ claim, text }];
      });
      // Places that disagree are shown together, because either one can be wrong.
      const stop = (claims: Claim[], reason: string) => {
        const sentences = new Set(claims.map((claim) => other.paragraphs.find(isAt(claim))?.text));
        problem ??= unclearValue(file, [code], [...sentences].join(' / '), `${file}: ${reason} Correct it in Word, or leave this contract out.`);
      };

      if (TYPED_VALUES[type]) {
        for (const { text } of found) checkMismatch(other, file, code, text);
        const inOtherFormat = found.find(({ text }) => !isInOurFormat(code, text));
        const different = found.find(({ text }) => asExact(code, text) !== asExact(code, found[0]?.text ?? ''));
        const value = asExact(code, found[0]?.text ?? '');
        if (value === null || found.some(({ text }) => asExact(code, text) === null)) stop([first], `we could not read the ${label}.`);
        else if (inOtherFormat) stop([inOtherFormat.claim], formatAdvice(code, label, inOtherFormat.text));
        else if (different) stop([found[0]?.claim ?? first, different.claim], `the ${label} is not the same everywhere.`);
        else values.set(code, value);
        continue;
      }
      // The signature block can have the value in capitals, so the spelling has to come from another place.
      const value = found.find(({ claim, text }) =>
        claim.form === 'exact' && found.every((item) => item.text.toLowerCase() === text.toLowerCase()));
      const different = found.find(({ text }) => text.toLowerCase() !== found[0]?.text.toLowerCase());
      if (value) values.set(code, value.text);
      else stop(different ? [found[0]?.claim ?? first, different.claim] : [found[1]?.claim ?? first], `we could not read the ${label} safely. Check that your first contract has the full text of it.`);
    }
  }
  // Two dates in another order than in the reference are read without an error, but swapped.
  const [start, end] = [START_DATE, END_DATE].map((code) => parseDate(values.get(code) ?? ''));
  if (start && end && start >= end) {
    const place = places.find(({ codes }) => codes.includes(START_DATE));
    problem ??= unclearValue(file, [START_DATE, END_DATE], place && other.paragraphs.find(isAt(place))?.text,
      `${file}: the start date is not before the completion date. Correct it in Word, or leave this contract out.`);
  }
  return { values, problem };
}

/** What the other contract says at this place, or null when that is not certain. */
function readPlace(reference: Contract, claims: Claim[], claim: Claim, other: Contract, code: string, known: Values): string | null {
  const text = reference.paragraphs.find(isAt(claim))?.text ?? '';
  const otherText = other.paragraphs.find(isAt(claim))?.text ?? '';
  const here = claims.filter(isAt(claim));
  const fixed = [...here, null].map((place, i) => text.slice(here[i - 1]?.end ?? 0, place?.start));
  const typed = TYPED_VALUES[catalog.find((field) => field.code === code)?.type ?? ''];

  const exact = readExactly(fixed, here, claim, otherText, code, known);
  if (!typed) return exact;
  // The fixed text can be different here, but a date, amount or percentage can be recognized.
  const onlyOneIn = (part: string | null) => {
    const matches = part?.match(typed) ?? [];
    return matches.length === 1 ? matches[0] : null;
  };
  return onlyOneIn(exact) ?? (onlyOneIn(text) ? onlyOneIn(otherText) : null) ?? onlyOneIn(readBetweenSameWords(fixed, here.indexOf(claim), otherText));
}

/** The text at this place when the rest of the paragraph is the same and can be read in only one way. */
function readExactly(fixed: string[], here: Claim[], claim: Claim, otherText: string, code: string, known: Values): string | null {
  const read = (anything: string) => {
    const pattern = fixed.map((part, i) => {
      const place = here[i];
      if (!place) return escape(part);
      const [other = ''] = place.codes;
      const value = place.codes.includes(code) ? undefined : known.get(other);
      return escape(part) + (value === undefined ? anything : `(${escape(writeValue(other, place.form, value))})`);
    }).join('');
    return new RegExp(`^${pattern}$`, 'su').exec(otherText)?.slice(1) ?? [];
  };
  // When the shortest and the longest reading are equal, there is no other one.
  const [shortest, longest] = [read('(.+?)'), read('(.+)')];
  if (shortest.some((part, i) => part !== longest[i])) return null;
  return shortest[here.indexOf(claim)] ?? null;
}

const escape = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');

/** What stands between the nearest words that both texts have around this place. */
function readBetweenSameWords(fixed: string[], place: number, otherText: string): string | null {
  const chunks = (text: string): string[] => text.match(/\S+/g) ?? [];
  const marker = (i: number) => `\0${i}`;
  const words = fixed.flatMap((part, i) => [...chunks(part), ...(i < fixed.length - 1 ? [marker(i)] : [])]);
  const otherWords = chunks(otherText);
  const position = words.indexOf(marker(place));
  const same = align(words, otherWords);
  const [before, startsAfter] = same.findLast(([i]) => i < position) ?? [-1, -1];
  const [after, endsBefore] = same.find(([i]) => i > position) ?? [words.length, otherWords.length];
  const hasOtherPlace = words.slice(before + 1, after).some((word) => word.startsWith('\0') && word !== marker(place));
  return hasOtherPlace ? null : otherWords.slice(startsAfter + 1, endsBefore).join(' ');
}

// ---------------------------------------------------------------------------
// Values that cannot be read or written safely
// ---------------------------------------------------------------------------

const NUMBER_WORD = `(?:${NUMBER_WORDS.join('|')})`;
/** Also finds formats that we do not write, such as 4/6/2026 or 5%, so that they are refused and not missed. */
const TYPED_VALUES: Record<string, RegExp> = {
  date: /[A-Z][a-z]+ \d{1,2}, \d{4}|\d{1,2}\/\d{1,2}\/\d{4}/g,
  currency: /\$\d[\d,]*(?:\.\d+)?/g,
  percentage: new RegExp(`\\b${NUMBER_WORD}(?:[ -]${NUMBER_WORD})* percent(?: \\(\\d{1,3}%\\))?|\\d+(?:\\.\\d+)? ?(?:%|percent)`, 'gi'),
};

/** True for a date in any letter case. "Section 12, 2026" only looks like one. */
export const hasDate = (text: string) =>
  (text.match(new RegExp(TYPED_VALUES.date ?? '', 'gi')) ?? []).some((date) => parseDate(date) !== null);

function asExact(code: string, text: string): string | null {
  try {
    return writeValue(code, 'exact', text);
  } catch {
    return null;
  }
}

const isInOurFormat = (code: string, text: string) => {
  const exact = asExact(code, text);
  return exact !== null && (exact === text || writeValue(code, 'shortDate', exact) === text);
};

const formatAdvice = (code: string, label: string, text: string) => {
  const advice = [...new Set([writeValue(code, 'exact', text), writeValue(code, 'shortDate', text)])].map((item) => `"${item}"`).join(' or ');
  return `the ${label} is written as "${text}". Please write it as ${advice}.`;
};

/** Stops when the first contract has a value in a format that new contracts would not repeat. */
export function checkFormats(reference: Contract, claims: Claim[], file: string): void {
  for (const claim of claims) {
    const field = expectedFields.find(({ code }) => claim.codes.includes(code));
    if (!field || !TYPED_VALUES[field.type] || claim.form === 'words' || isInOurFormat(field.code, claim.text)) continue;
    const sentence = reference.paragraphs.find(isAt(claim))?.text;
    throw unclearValue(file, [field.code], sentence, `${file}: ${formatAdvice(field.code, field.label, claim.text)} Then add the file again.`);
  }
}

/** Common words, such as "Electrical Work", that the legal text can also use in another letter case. */
const DESCRIBES_WORK = ['scope_name', 'scope_description'];
export const canStayInOtherCase = (code: string) => DESCRIBES_WORK.includes(code);

/** Places with this value in another letter case. They would stay in the template as fixed text. */
function leftInOtherCase(contract: Contract, claims: Claim[], code: string, value: string): Place[] {
  const others = claims.filter(({ codes }) => !codes.includes(code));
  return findOtherCases(contract, code, value).filter((place) =>
    !others.some((claim) => isAt(claim)(place) && claim.start <= place.start && place.end <= claim.end));
}

/** The letter case to use instead of this one, because it would leave the value in other places. */
export function suggestOtherCase(contract: Contract, claims: Claim[], code: string, value: string): string | null {
  const texts = leftInOtherCase(contract, claims, code, value).map(({ text }) => text);
  const complete = texts.find((text) => leftInOtherCase(contract, claims, code, text).length === 0);
  return complete ?? (canStayInOtherCase(code) ? texts[0] : null) ?? null;
}

/** Stops when no single letter case finds a value everywhere, so that no answer could replace it completely. */
export function checkLetterCase(reference: Contract, claims: Claim[], values: Values, file: string): void {
  for (const { code, label } of expectedFields) {
    const value = values.get(code);
    if (value === undefined || canStayInOtherCase(code) || suggestOtherCase(reference, claims, code, value) !== null) continue;
    const [left] = leftInOtherCase(reference, claims, code, value);
    if (!left) continue;
    throw unclearValue(file, [code], reference.paragraphs.find(isAt(left))?.text,
      `${file}: the ${label} is also written as "${left.text}". Please write it the same way everywhere, then add the file again.`);
  }
}

const unclearValue = (file: string, fields: string[], sentence: string | undefined, message: string) =>
  new ContractError('VALUE_UNCLEAR', message, { file, fields, sentence });

/** Stops the setup when words and figures disagree, and shows the paragraph that caused it. */
export function checkMismatch(contract: Contract, file: string, code: string, value: string): void {
  const mismatch = findMismatch(contract, code, value);
  if (!mismatch) return;

  const isWrong = (paragraphs: Paragraph[]) => findMismatch({ ...contract, paragraphs }, code, value) !== null;
  const { paragraphs } = contract;
  const places = findPlaces(contract, code, value);
  const withValue = paragraphs.filter((paragraph) => places.some(isAt(paragraph)));
  // A value such as "five percent (10%)" is wrong by itself. Otherwise one paragraph is, or one
  // paragraph together with the figures, because words and figures can be in separate paragraphs.
  const cause = isWrong([])
    ? paragraphs.find(({ text }) => text.includes(value))
    : paragraphs.find((paragraph) => isWrong([paragraph])) ?? paragraphs.find((paragraph) => isWrong([paragraph, ...withValue]));
  const what = mismatch === 'AMOUNT_MISMATCH' ? 'contract amount' : 'retainage';
  throw new ContractError(
    mismatch,
    `In ${file}, the ${what} in words does not match the figures, or is written in another way than we can check. Correct it in Word, or use another contract.`,
    { file, fields: [code], sentence: cause?.text },
  );
}

// ---------------------------------------------------------------------------
// Comparing the fixed wording
// ---------------------------------------------------------------------------

/** For each paragraph of the reference, its different wordings. The first one is the reference's. */
export function compareLines(contracts: Contract[], lines: Line[][], values: Values[]): Variant[][] {
  const textOf = (contract: number, position: number) => contracts[contract]?.paragraphs[position]?.text;
  const fits = (line: Line, contract: number, position: number) =>
    fillText(line.text, line.places, values[contract] ?? new Map()) === textOf(contract, position);

  return (lines[0] ?? []).map((referenceLine, position) => {
    const variants: Variant[] = [{ line: referenceLine, contracts: [0] }];
    lines.slice(1).forEach((others, i) => {
      const contract = i + 1;
      const line = others[position];
      if (!line) return;
      const variant = variants.find((item) => {
        if (fits(item.line, contract, position)) return true;
        // A value already in capitals hides that this place is in capitals for every contract.
        if (item.line.text !== line.text || !item.contracts.every((user) => fits(line, user, position))) return false;
        item.line = line;
        return true;
      });
      if (variant) variant.contracts.push(contract);
      else variants.push({ line, contracts: [contract] });
    });
    return variants;
  });
}

/** Stops when the texts of a paragraph do not have the same fields in the same order. One could hide an old value (D46). */
export function checkSameLabels(variants: Variant[][], contracts: Contract[], files: string[]): void {
  for (const [first, ...others] of variants) {
    for (const other of others) {
      if (!first || labelsIn(first.line) === labelsIn(other.line)) continue;
      const [incomplete, complete] = first.line.places.length < other.line.places.length ? [first, other] : [other, first];
      const codes = complete.line.places.map(({ code }) => code).filter((code) => !incomplete.line.places.some((place) => place.code === code));
      const contract = incomplete.contracts[0] ?? 0;
      throw unclearValue(files[contract] ?? '', [...new Set(codes)], contracts[contract]?.paragraphs.find(isAt(incomplete.line))?.text,
        `${files[contract]}: this sentence does not have the same details as in your other contracts. Correct it in Word, or leave this contract out.`);
    }
  }
}

const labelsIn = (line: Line) => line.places.map(({ code }) => code).join();

/** True when a paragraph of this contract is in another position than in the reference, also when it was renumbered. */
export function hasMovedParagraphs(variants: Variant[][], contract: number): boolean {
  const withoutNumber = (text = '') => text.replace(/^(?:ARTICLE\s+\d+\.?|\d+(?:\.\d+)+\.?)\s*/i, '');
  const different = variants.filter(([first]) => !first?.contracts.includes(contract));
  const referenceTexts = different.map(([first]) => withoutNumber(first?.line.text));
  return different.some((paragraph, position) => {
    const text = withoutNumber(paragraph.find(({ contracts }) => contracts.includes(contract))?.line.text);
    return referenceTexts.some((other, i) => i !== position && other === text);
  });
}

// ---------------------------------------------------------------------------
// Differences between two texts
// ---------------------------------------------------------------------------

/** Pairs of positions with the same word, in order, as many as possible. */
function align(a: string[], b: string[]): [number, number][] {
  // lengths[i][j]: how many words can be paired from a[i] and b[j] onwards.
  const lengths = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const at = (i: number, j: number) => lengths[i]?.[j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lengths[i]![j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i] === b[j]) pairs.push([i++, j++]);
    else if (at(i + 1, j) >= at(i, j + 1)) i++;
    else j++;
  }
  return pairs;
}

const TOKEN = /\[[^\]]*\]|[\p{L}\p{N}]+|\s+|./gsu;

/** The smallest replacements that turn one text into the other, so the rest keeps its formatting. */
export function textEdits(from: string, to: string): { start: number; end: number; newText: string }[] {
  const [old, current] = [from.match(TOKEN) ?? [], to.match(TOKEN) ?? []];
  const lengthOf = (tokens: string[]) => tokens.join('').length;
  const edits: { start: number; end: number; newText: string }[] = [];
  const add = (i: number, iEnd: number, j: number, jEnd: number) => {
    const start = lengthOf(old.slice(0, i));
    edits.push({ start, end: start + lengthOf(old.slice(i, iEnd)), newText: current.slice(j, jEnd).join('') });
  };

  let [i, j] = [0, 0];
  for (const [same, sameInCurrent] of align(old, current)) {
    const [removed, added] = [same - i, sameInCurrent - j];
    if (removed === 0 && added === 0) [i, j] = [same + 1, sameInCurrent + 1];
    // Only text that is there can be replaced, so a pure addition or removal takes the next word along.
    else if (removed > 0 && added > 0) {
      add(i, same, j, sameInCurrent);
      [i, j] = [same + 1, sameInCurrent + 1];
    }
  }
  const [removed, added] = [old.length - i, current.length - j];
  if (removed === 0 && added === 0) return edits;
  const needsWordBefore = (removed === 0 || added === 0) && i > 0 ? 1 : 0;
  add(i - needsWordBefore, old.length, j - needsWordBefore, current.length);
  return edits;
}
