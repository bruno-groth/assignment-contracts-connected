import type { Answers, Clause, FieldAnswer, Place, Review, ReviewedField, SharedPlace } from './types';

/** Extra words for labels that are not clear by themselves, and for values that are easily copied in part. */
export const FIELD_HINTS: Record<string, string> = {
  selling_company_dba: 'The trade name, if it is not the legal name',
  scope_due_date: 'The date the subcontract must be signed by',
  scope_retainage_percentage: 'Copy the words too, such as "five percent (5%)"',
};

// ---------------------------------------------------------------------------
// Her answers
// ---------------------------------------------------------------------------

/** What was found counts as her answer, because she sees it and confirms the list. */
export function firstAnswers(review: Review): Answers {
  return {
    fields: review.fields.flatMap(({ code, sourceText, status }): FieldAnswer[] =>
      sourceText !== null || status === 'not_in_contracts' ? [{ code, sourceText }] : []),
    placeChoices: [],
    clauseChoices: [],
  };
}

export const withField = (answers: Answers, answer: FieldAnswer): Answers => ({
  ...answers,
  fields: [...answers.fields.filter(({ code }) => code !== answer.code), answer],
});

export const withPlace = (answers: Answers, { part, index, start }: SharedPlace, code: string): Answers => ({
  ...answers,
  placeChoices: [...answers.placeChoices.filter((item) => !isSamePlace(item, { part, index, start })), { part, index, start, code }],
});

export const withClause = (answers: Answers, { part, index }: Clause, contract: number): Answers => ({
  ...answers,
  clauseChoices: [
    ...answers.clauseChoices.filter((item) => item.part !== part || item.index !== index),
    { part, index, contract },
  ],
});

/** The text in each editor she opened or typed in, by field code. */
export type Drafts = Record<string, string | undefined>;

/** She changed the text but did not choose "Use this text", so her answer is still the old one. */
export const isUnusedDraft = (draft: string | undefined, answer: string | null) =>
  draft !== undefined && cleanPasted(draft) !== cleanPasted(answer ?? '');

export const answerFor = ({ fields }: Answers, code: string) => fields.find((field) => field.code === code)?.sourceText ?? null;

export const unusedDrafts = (drafts: Drafts, answers: Answers) =>
  Object.keys(drafts).filter((code) => isUnusedDraft(drafts[code], answerFor(answers, code)));

/** The last answer for each field that was found in the contract. */
export type Accepted = Record<string, FieldAnswer>;

/** A refused text changes nothing here, so the way back stays the same after several of them. */
export const withAccepted = (accepted: Accepted, answers: Answers, fields: ReviewedField[]): Accepted => ({
  ...accepted,
  ...Object.fromEntries(answers.fields
    .filter(({ code, sourceText }) => sourceText !== null && fields.some((field) => field.code === code && field.places.length > 0))
    .map((answer) => [answer.code, answer])),
});

/** What she can go back to after a text that was refused. */
export function answerToGoBackTo({ code, status, sourceText, suggestion }: ReviewedField, accepted: Accepted): FieldAnswer | null {
  const answer = accepted[code];
  if (status !== 'not_found' || sourceText === null || !answer) return null;
  return [sourceText, suggestion].includes(answer.sourceText) ? null : answer;
}

/**
 * Drops the choices that the last check did not use. Otherwise an old choice could come back
 * after she corrects a value, without her seeing the question again.
 */
export function withoutOldChoices(answers: Answers, review: Review): Answers {
  return {
    ...answers,
    placeChoices: answers.placeChoices.filter((item) =>
      review.sharedPlaces.some((place) => isSamePlace(item, place) && place.choice === item.code)),
    clauseChoices: answers.clauseChoices.filter((item) =>
      review.clauses.some(({ part, index, choice }) => part === item.part && index === item.index && choice !== null)),
  };
}

type Position = Pick<Place, 'part' | 'index' | 'start'>;
const isSamePlace = (a: Position, b: Position) => a.part === b.part && a.index === b.index && a.start === b.start;

// ---------------------------------------------------------------------------
// What is still open
// ---------------------------------------------------------------------------

const OPTIONAL_FIELDS = ['selling_company_dba', 'selling_company_tin', 'scope_due_date'];
/** `optional` turns false when the contracts use different wording, because one of these could be the reason. */
export const mustExplainDifference = ({ code, optional }: ReviewedField) => !optional && OPTIONAL_FIELDS.includes(code);

/** The optional fields that share one line, until she opens them or they need an answer. */
export const isLeftOut = ({ optional, status, sourceText }: ReviewedField) =>
  optional && status === 'not_found' && sourceText === null;

/** A row without a usable answer. */
export const isUnanswered = (field: ReviewedField) => field.status === 'not_found' && !isLeftOut(field);

/** The suggestion is her text with other capital letters, and not a longer text. */
export const isOtherCase = ({ sourceText, suggestion }: ReviewedField) =>
  suggestion !== null && suggestion.toLowerCase() === sourceText?.toLowerCase();

const CAN_STAY_IN_OTHER_CASE = ['scope_name', 'scope_description'];
/** Whether "No, keep mine" is an answer. Otherwise the API asks the same question again, because her text would miss some places. */
export const canKeepOwnText = (field: ReviewedField) =>
  field.status !== 'not_found' && (!isOtherCase(field) || CAN_STAY_IN_OTHER_CASE.includes(field.code));

interface Kind {
  name: string;
  article: string;
  example: string;
  /** The ways of writing it that the API searches for. Anything else is refused, also when the contract has it. */
  isUsable: RegExp;
  /** It is this kind of value, but perhaps not complete or written in another way. */
  isSimilar: RegExp;
}

const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const AMOUNT: Kind = {
  name: 'amount', article: 'an', example: '$250,000.00',
  isUsable: /^\$(?:0|[1-9]\d{0,2}(?:,\d{3})*)\.\d{2}$/,
  isSimilar: /^[\s$.,()]*\d[\s$.,()\d]*$|\bdollars?\b/i,
};
const DATE: Kind = {
  name: 'date', article: 'a', example: 'March 9, 2026',
  isUsable: new RegExp(`^(?:(?:${MONTH})\\s+\\d{1,2},\\s*\\d{4}|\\d{1,2}/\\d{1,2}/\\d{4}|\\d{4}-\\d{2}-\\d{2})$`, 'i'),
  isSimilar: /\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b.*\d|\d.*\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b|^\d+[-/.]\d+([-/.]\d+)?$/i,
};
const RETAINAGE: Kind = {
  name: 'retainage rate', article: 'a', example: 'five percent (5%)',
  isUsable: /^[a-z]+(?:[- ][a-z]+)* percent \(\d{1,3}%\)$/,
  isSimilar: /%|\bpercent\b|^\d{1,3}$/i,
};

function kindOf(code: string): Kind | null {
  if (code === 'scope_amount') return AMOUNT;
  if (code === 'scope_retainage_percentage') return RETAINAGE;
  return code.endsWith('_date') ? DATE : null;
}

/** Why her text was refused. It says that a text is not in the contract only when nothing suggests that it is. */
export function refusalOf(field: ReviewedField, fields: ReviewedField[], file: string): string | null {
  const { code, label, sourceText, status, suggestion } = field;
  if (status !== 'not_found' || suggestion !== null || sourceText === null) return null;

  const kind = kindOf(code);
  if (kind && !kind.isUsable.test(sourceText)) {
    return kind.isSimilar.test(sourceText)
      ? `Paste the whole ${kind.name} as written in your contract, such as ${kind.example}.`
      : `This is not ${kind.article} ${kind.name}. Paste it as written in your contract, such as ${kind.example}.`;
  }
  // The API looks for a title only there, so the text can be anywhere else.
  if (code.endsWith('_signer_title')) {
    return `We can't use "${sourceText}" as the ${label}. Copy the whole text after "Title:", where this person signs.`;
  }
  // Part of a longer word, or of the text of another detail.
  if (fields.some(({ places }) => places.some(({ sentence }) => sentence.includes(sourceText)))) {
    return `"${sourceText}" is in ${file}, but we can't use it as the ${label}. Copy the whole ${label} as it is written there.`;
  }
  return `We couldn't find "${sourceText}" in ${file}. Copy the whole text exactly as it is written there.`;
}

/** Fields whose only places were all given to other fields. */
export const fieldsWithoutPlace = ({ fields, sharedPlaces }: Review) =>
  fields.filter(({ code, places }) =>
    places.length > 0
    && places.every((place) => sharedPlaces.some((shared) => isSamePlace(shared, place) && shared.choice !== null && shared.choice !== code)));

/** Something she has to do before saving. `target` is the id of the element to bring her to. */
export interface OpenItem {
  target: string;
  text: string;
}

export const PROBLEM_ID = 'setup-problem';
export const NAME_ID = 'setup-template-name';
export const fieldId = (code: string) => `setup-field-${code}`;
export const placeId = ({ part, index, start }: Position) => `setup-place-${part}-${index}-${start}`;
export const clauseId = ({ part, index }: Pick<Clause, 'part' | 'index'>) => `setup-clause-${part}-${index}`;

/** Follows the order of the screen. `order` is the order of the rows, and `unused` has the fields with an unused draft. */
export function openItems(review: Review, order: string[], templateName: string, unused: string[] = []): OpenItem[] {
  const emptied = fieldsWithoutPlace(review);
  const rows = inOrder(review.fields, order).flatMap((field): OpenItem[] => {
    const target = fieldId(field.code);
    if (unused.includes(field.code)) return [{ target, text: `Your new text for ${field.label} is not used yet. Choose "Use this text" first.` }];
    if (field.suggestion !== null) return [{ target, text: `Confirm the ${isOtherCase(field) ? 'capital letters' : 'full text'} of ${field.label}.` }];
    if (isUnanswered(field)) return [{ target, text: `${field.label} needs an answer.` }];
    if (emptied.includes(field)) return [{ target, text: `No place was chosen for ${field.label}.` }];
    return [];
  });
  return [
    ...(review.problem ? [{ target: PROBLEM_ID, text: 'There is a problem with one of your contracts.' }] : []),
    ...rows,
    ...review.sharedPlaces.filter(({ choice }) => choice === null)
      .map((place) => ({ target: placeId(place), text: `Choose what "${place.text}" is.` })),
    ...review.clauses.filter(({ choice }) => choice === null)
      .map((clause) => ({ target: clauseId(clause), text: 'Choose the wording your template should use.' })),
    ...(templateName.trim() === '' ? [{ target: NAME_ID, text: 'Give your template a name.' }] : []),
  ];
}

/** Rows that need her come first and the optional ones last. Decided once, so that rows do not jump while she answers. */
export function rowOrder(fields: ReviewedField[]): string[] {
  const rank = (field: ReviewedField) => {
    if (isLeftOut(field)) return 2;
    return isUnanswered(field) || field.suggestion !== null ? 0 : 1;
  };
  return fields.toSorted((a, b) => rank(a) - rank(b)).map(({ code }) => code);
}

export const inOrder = (fields: ReviewedField[], order: string[]) =>
  fields.toSorted((a, b) => order.indexOf(a.code) - order.indexOf(b.code));

// ---------------------------------------------------------------------------
// Showing text from the contract
// ---------------------------------------------------------------------------

export interface MarkedText {
  before: string;
  marked: string;
  after: string;
}

/** The sentence around a value, cut at whole words when it is long. */
export function markPlace({ sentence, start, end }: Place, around = 40): MarkedText {
  const before = sentence.slice(0, start);
  const after = sentence.slice(end);
  return {
    before: before.length > around ? `… ${before.slice(-around).replace(/^\S*\s/, '')}` : before,
    marked: sentence.slice(start, end),
    after: after.length > around ? `${after.slice(0, around).replace(/\s\S*$/, '')} …` : after,
  };
}

/** The place that explains a value best: written like the value itself, with other words around it. */
export function clearestPlace({ places, sourceText }: ReviewedField): Place | undefined {
  const inSentences = places.filter((place) => !isWholeParagraph(place));
  return inSentences.find(({ text }) => text === sourceText) ?? inSentences[0] ?? places[0];
}

export const isWholeParagraph = ({ sentence, text }: Place) => sentence.trim() === text.trim();

/** "header" or "footer", or null for the normal text. */
export function pagePart({ part }: Pick<Place, 'part'>): 'header' | 'footer' | null {
  if (part.includes('header')) return 'header';
  return part.includes('footer') ? 'footer' : null;
}

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

/** "first" or "second" when several paragraphs have the same text, such as "Title: President". Otherwise null. */
export function whichOne(places: SharedPlace[], place: SharedPlace): string | null {
  const paragraphs = [...new Set(places.filter(({ sentence }) => sentence === place.sentence).map(paragraphKey))];
  if (paragraphs.length < 2) return null;
  const position = paragraphs.indexOf(paragraphKey(place));
  return ORDINALS[position] ?? `number ${position + 1}`;
}
const paragraphKey = ({ part, index }: Place) => `${part} ${index}`;

/** Marks the part in which the texts differ, at whole words. */
export function markDifference(texts: string[]): MarkedText[] {
  const words = texts.map((text) => text.split(/(?<=\s)/));
  const shortest = Math.min(...words.map(({ length }) => length));
  const isShared = (pick: (items: string[]) => string | undefined) => new Set(words.map(pick)).size === 1;

  let start = 0;
  while (start < shortest && isShared((items) => items[start])) start++;
  let end = 0;
  while (end < shortest - start && isShared((items) => items.at(-1 - end))) end++;

  return words.map((items) => {
    const different = items.slice(start, items.length - end).join('');
    const marked = different.trimEnd();
    return {
      before: items.slice(0, start).join(''),
      marked,
      after: different.slice(marked.length) + items.slice(items.length - end).join(''),
    };
  });
}

/** Two sentences can arrive together, split by " / ". */
export const splitSentences = (sentence: string) => sentence.split(' / ').filter((text) => text.trim() !== '');

/** A pasted value can have line breaks that are not in the contract. */
export const cleanPasted = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();
