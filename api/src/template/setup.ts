import { createHash } from 'node:crypto';
import { strFromU8, unzipSync } from 'fflate';
import { catalog } from '../catalog/catalog.ts';
import {
  canStayInOtherCase, checkFormats, checkLetterCase, checkMismatch, checkSameLabels, claimPlaces, compareLines, expectedFields, hasDate, hasMovedParagraphs, labelLines, labelOf,
  readValues, suggestOtherCase, textEdits, type Claim, type Line, type Reading, type Values, type Variant,
} from './comparison.ts';
import { ContractError } from '../contract/errors.ts';
import { fillContract, writeValue, type TemplatePlace } from './filler.ts';
import type { Place } from '../contract/finder.ts';
import { proveTemplate } from './proof.ts';
import { readContract, type Contract } from '../contract/reader.ts';
import { highestNumber, isSameProject, type NewCompanyData } from '../storage/company.ts';

export interface UploadedFile {
  name: string;
  content: Uint8Array;
}

export interface FieldAnswer {
  code: string;
  /** The text in the first contract. Null means "Not in my contracts". Leave the field out when it is not known yet. */
  sourceText: string | null;
  /** The user saw the suggested longer value and keeps this one. */
  keepAsIs?: boolean;
}

export interface PlaceChoice extends Pick<Place, 'part' | 'index' | 'start'> {
  code: string;
}

export interface ClauseChoice {
  part: string;
  index: number;
  /** Position in the upload of a contract that uses the picked text. */
  contract: number;
}

export interface Answers {
  /** Can also have buying_company_* fields, which help to notice values that both companies share. */
  fields: FieldAnswer[];
  placeChoices?: PlaceChoice[];
  clauseChoices?: ClauseChoice[];
}

/** A place with the whole paragraph around it. */
export type PlaceInSentence = Place & { sentence: string };

export type FieldStatus = 'found' | 'not_found' | 'not_in_contracts' | 'not_double_checked';

export interface ReviewedField {
  code: string;
  label: string;
  /**
   * Trade name, tax ID and signing deadline do not need an answer. Show them together when not found.
   * False once the contracts use different wording, because the difference could be one of these.
   */
  optional: boolean;
  sourceText: string | null;
  status: FieldStatus;
  places: PlaceInSentence[];
  /**
   * The longer value, when this one looks incomplete and the user has not answered yet. Or the value
   * in the letter case of the body, when this one would leave it there: keepAsIs does not answer that,
   * except for the scope name and description.
   */
  suggestion: string | null;
}

export interface SharedPlace extends PlaceInSentence {
  options: { code: string; label: string }[];
  choice: string | null;
}

export interface Clause {
  part: string;
  index: number;
  /** The first text is the first contract's. `contract` is the value to send back as the choice. */
  texts: { contract: number; text: string; original: string; files: string[] }[];
  choice: number | null;
  /** Show a warning, because a text can have an old value: they differ in a number or date, or a required field is "Not in my contracts". */
  looksLikeValue: boolean;
}

export interface Review {
  fields: ReviewedField[];
  sharedPlaces: SharedPlace[];
  /** Empty until every field, suggestion and shared place has an answer, and also the optional fields when wording differs. */
  clauses: Clause[];
  /** Sentences of the template with a date that is not a field, so every new contract repeats it (D49). Empty until every field has an answer. */
  fixedDates: string[];
}

/** The content of template.json. It holds labels only, no value from a past contract. */
export interface Template {
  name: string;
  fields: { code: string; label: string; type: string }[];
  /** In reading order, body first. */
  places: TemplatePlace[];
  clauseChoices: { part: string; index: number; text: string }[];
  /** SHA-256 of the template file, in hexadecimal. */
  fingerprint: string;
}

export interface Project {
  name: string | null;
  number: string | null;
  address: string | null;
  owner: string | null;
  highestSubcontractNumber: string | null;
}

/** What data/company.json needs. It has no subcontractor details. */
export interface CompanyData {
  projects: Project[];
  retainageSeen: { value: string; project: string | null; contracts: number }[];
  /** Where retainageSeen comes from. The number tells whether a contract was already counted. */
  pastContracts: { number: string | null; project: string | null; retainage: string }[];
}

export interface SavedSetup {
  file: Uint8Array;
  template: Template;
  company: NewCompanyData;
}

const OPTIONAL_FIELDS = ['selling_company_dba', 'selling_company_tin', 'scope_due_date'];
/** Fields whose value is easily copied without its last words, such as "Summit Ridge Electric". */
const CHECKED_FOR_MISSING_WORDS = [
  'selling_company_name', 'scope_name', 'scope_description', 'project_name', 'project_location_address', 'project_owner_name',
];

/** Everything the first screen shows. Throws ContractError for a file that cannot be used. */
export function reviewSetup(files: UploadedFile[], answers: Answers): Review {
  const { problem, ...review } = reviewWithProblem(files, answers);
  if (problem) throw problem;
  return review;
}

/** Like reviewSetup, but a problem with the answers so far comes back with the rows, so that she can correct them (D48). */
export function reviewWithProblem(files: UploadedFile[], answers: Answers): Review & { problem: ContractError | null } {
  const { fields, sharedPlaces, clauses, fixedDates, problem } = inspect(files, answers);
  return { fields, sharedPlaces, clauses, fixedDates, problem };
}

/** Creates the template and proves it. Throws ContractError while an answer is missing, or when the proof fails. */
export async function createTemplate(files: UploadedFile[], answers: Answers, name: string): Promise<SavedSetup> {
  const { contracts, values, places, variants, fields, sharedPlaces, clauses, problem } = inspect(files, answers);
  if (problem) throw problem;
  refuseUnanswered(fields, sharedPlaces, clauses);

  const [reference, referenceFile] = [contracts[0], files[0]];
  if (!reference || !referenceFile) throw new Error('Unreachable: inspect refuses an empty upload.');

  const chosen = chooseTexts(variants, clauses);
  const templatePlaces = chosen.flatMap(({ line }) => line.places);

  const hasNumber = templatePlaces.some(({ code }) => code === 'scope_contract_number');
  const title = hasNumber ? `Subcontract ${labelOf('scope_contract_number')}` : 'Subcontract';
  const labels = places.flatMap((place) => {
    const [code] = place.codes;
    return expectedFields.some((field) => field.code === code) ? [{ ...place, newText: labelOf(code ?? '') }] : [];
  });
  let file = await fillContract(referenceFile.content, labels, title);

  // A second pass, because the picked texts have labels too.
  const edits = chosen.flatMap(({ line }, position) => {
    const current = variants[position]?.[0]?.line.text ?? '';
    return textEdits(current, line.text).map((edit) => ({ ...edit, part: line.part, index: line.index }));
  });
  if (edits.length > 0) file = await fillContract(file, edits, title);

  proveTemplate({
    file,
    title,
    places: templatePlaces,
    contracts: contracts.map((contract, position) => ({ contract, values: values[position] ?? new Map() })),
    pickedClauses: chosen
      .filter((_, position) => (variants[position]?.length ?? 0) > 1)
      .map(({ line: { part, index }, contracts: users }) => ({ part, index, contracts: users })),
  });

  return {
    file,
    template: {
      name,
      fields: expectedFields
        .filter(({ code }) => templatePlaces.some((place) => place.code === code))
        .map(({ code, label, type }) => ({ code, label, type })),
      places: templatePlaces,
      clauseChoices: chosen
        .filter((_, position) => (variants[position]?.length ?? 0) > 1)
        .map(({ line: { part, index, text } }) => ({ part, index, text })),
      fingerprint: createHash('sha256').update(file).digest('hex'),
    },
    company: companyData(values),
  };
}

/** The text of each paragraph in the template. Leaves out a clause without a choice. */
const chooseTexts = (variants: Variant[][], clauses: Clause[]): Variant[] =>
  variants.map((texts) => {
    const choice = clauses.find(({ part, index }) => part === texts[0]?.line.part && index === texts[0].line.index)?.choice;
    return choice === undefined ? texts[0] : texts.find(({ contracts: users }) => users[0] === choice);
  }).filter((variant) => variant !== undefined);

function refuseUnanswered(fields: ReviewedField[], sharedPlaces: SharedPlace[], clauses: Clause[]): void {
  const missing = fields.filter((field) => !isHandled(field));
  if (missing.length > 0) {
    throw new ContractError('FIELDS_MISSING', `Some details still need an answer: ${labelsOf(missing)}.`, { fields: codesOf(missing) });
  }
  const unconfirmed = fields.filter(({ suggestion }) => suggestion !== null);
  if (unconfirmed.length > 0) {
    throw new ContractError('NAME_NOT_CONFIRMED', `Please confirm the full text of: ${labelsOf(unconfirmed)}.`, { fields: codesOf(unconfirmed) });
  }
  const open = sharedPlaces.find(({ choice }) => choice === null);
  if (open) {
    throw new ContractError('PLACE_NOT_CHOSEN', `"${open.text}" can be more than one detail. Please choose which one it is.`, {
      fields: codesOf(open.options), sentence: open.sentence,
    });
  }
  const emptied = withoutPlace(fields, sharedPlaces);
  if (emptied.length > 0) {
    throw new ContractError('PLACE_NOT_CHOSEN', `No place was chosen for: ${labelsOf(emptied)}.`, { fields: codesOf(emptied) });
  }
  const undecided = clauses.find(({ choice }) => choice === null);
  if (undecided) {
    throw new ContractError('CLAUSE_NOT_CHOSEN', 'Your contracts use different texts here. Please choose one.', {
      sentence: undecided.texts[0]?.original,
    });
  }
}

/** Fields that had only shared places, all given to other fields. */
const withoutPlace = (fields: ReviewedField[], sharedPlaces: SharedPlace[]) =>
  fields.filter(({ code, places }) =>
    places.length > 0 && places.every((place) => sharedPlaces.some((shared) => isSamePlace(shared, place) && shared.choice !== code)));

const labelsOf = (fields: { label: string }[]) => fields.map(({ label }) => label).join(', ');
const codesOf = (fields: { code: string }[]) => fields.map(({ code }) => code);
const isHandled = ({ status, optional, sourceText }: ReviewedField) =>
  status !== 'not_found' || (optional && sourceText === null);
const isSamePlace = (a: PlaceChoice | Place, b: PlaceChoice | Place) =>
  a.part === b.part && a.index === b.index && a.start === b.start;

// ---------------------------------------------------------------------------
// Inspecting the contracts with the answers so far
// ---------------------------------------------------------------------------

interface Inspection extends Review {
  contracts: Contract[];
  /** The values of each contract, in the order of the upload. */
  values: Values[];
  /** Places of the first contract, with one field each where that is known. */
  places: Claim[];
  /** For each paragraph, its wordings. Empty until the clauses can be compared. */
  variants: Variant[][];
  /** The first reason why the contracts cannot be compared. Later steps are skipped. */
  problem: ContractError | null;
}

function inspect(files: UploadedFile[], answers: Answers): Inspection {
  const contracts = readContracts(files);
  const [reference] = contracts;
  const [referenceFile] = files;
  if (!reference || !referenceFile) throw new ContractError('NOT_A_WORD_FILE', 'Add at least one contract.');

  const known = new Map(answers.fields.flatMap(({ code, sourceText }): [string, string][] => {
    const isKnown = code !== 'scope_amount_in_words' && catalog.some((field) => field.code === code);
    return isKnown && sourceText?.trim() ? [[code, sourceText.trim()]] : [];
  }));
  let problem: ContractError | null = null;
  const attempt = <T>(step: () => T): T | undefined => {
    if (problem) return undefined;
    try {
      return step();
    } catch (error) {
      if (!(error instanceof ContractError)) throw error;
      problem = error;
      return undefined;
    }
  };
  attempt(() => known.forEach((value, code) => checkMismatch(reference, referenceFile.name, code, value)));

  const sentenceOf = (place: Place) => ({ ...withoutCodes(place), sentence: textAt(reference, place) });
  const claims = claimPlaces(reference, known);
  const sharedPlaces = claims.filter(({ codes }) => codes.length > 1).map((claim): SharedPlace => {
    const choice = answers.placeChoices?.find((item) => isSamePlace(item, claim))?.code ?? '';
    return {
      ...sentenceOf(claim),
      options: claim.codes.map((code) => ({ code, label: catalog.find((field) => field.code === code)?.label ?? '' })),
      choice: claim.codes.includes(choice) ? choice : null,
    };
  });
  attempt(() => checkFormats(reference, claims, referenceFile.name));
  attempt(() => checkLetterCase(reference, claims, known, referenceFile.name));
  const places = claims.map((claim) => {
    const choice = sharedPlaces.find((shared) => isSamePlace(shared, claim))?.choice;
    return choice ? { ...claim, codes: [choice] } : claim;
  });

  const referenceValues = new Map(expectedFields.flatMap(({ code }): [string, string][] => {
    const value = known.get(code);
    return value !== undefined && claims.some(({ codes }) => codes.includes(code)) ? [[code, writeValue(code, 'exact', value)]] : [];
  }));
  const referenceReading: Reading = { values: referenceValues, problem: null };
  const readings = attempt(() => contracts.map((contract, position) =>
    position === 0 ? referenceReading : readValues(reference, places, contract, files[position]?.name ?? ''))) ?? [referenceReading];
  const values = readings.map((reading) => reading.values);

  const fields = expectedFields.map(({ code, label }): ReviewedField => {
    const answer = answers.fields.findLast((field) => field.code === code);
    const own = claims.filter(({ codes }) => codes.includes(code));
    const isAnsweredAbsent = answer !== undefined && answer.sourceText === null;
    const value = known.get(code);
    const otherCase = value === undefined || (answer?.keepAsIs && canStayInOtherCase(code)) ? null : suggestOtherCase(reference, claims, code, value);
    const isDoubleChecked = values.some((items) => items.has(code) && items.get(code) !== referenceValues.get(code));
    return {
      code,
      label,
      optional: OPTIONAL_FIELDS.includes(code),
      sourceText: value ?? null,
      status: isAnsweredAbsent ? 'not_in_contracts' : own.length === 0 ? 'not_found' : isDoubleChecked ? 'found' : 'not_double_checked',
      places: own.map(sentenceOf),
      suggestion: otherCase ?? (CHECKED_FOR_MISSING_WORDS.includes(code) && !answer?.keepAsIs ? suggestLongerValue(reference, own) : null),
    };
  });

  const isReady = fields.every((field) => isHandled(field) && field.suggestion === null)
    && sharedPlaces.every(({ choice }) => choice !== null)
    && withoutPlace(fields, sharedPlaces).length === 0;
  const variants = (isReady && attempt(() => compareContracts(files, contracts, places, readings))) || [];
  const different = variants.filter((texts) => texts.length > 1);
  // A signing deadline that nobody mentioned would look like a clause, so first ask about it.
  const unasked = different.length > 0 ? fields.filter(({ status, optional }) => optional && status === 'not_found') : [];
  unasked.forEach((field) => { field.optional = false; });
  const clauses = unasked.length > 0 ? [] : different.map((texts) => toClause(texts, contracts, files, answers.clauseChoices ?? []));
  // The contracts can have that field after all, and then its old value looks like wording.
  if (fields.some(({ status, optional }) => status === 'not_in_contracts' && !optional)) {
    clauses.forEach((clause) => { clause.looksLikeValue = true; });
  }
  const fixedDates = unasked.length > 0 ? [] : chooseTexts(variants, clauses).map(({ line }) => line.text).filter(hasDate);
  return { contracts, values, places, variants, fields, sharedPlaces, clauses, fixedDates, problem };
}

const withoutCodes = ({ part, index, start, end, text, form }: Place): Place => ({ part, index, start, end, text, form });
const textAt = (contract: Contract, { part, index }: { part: string; index: number }) =>
  contract.paragraphs.find((paragraph) => paragraph.part === part && paragraph.index === index)?.text ?? '';

/** The longer value, when the same text follows this one in every place. */
function suggestLongerValue(contract: Contract, places: Place[]): string | null {
  const place = places.find(({ form }) => form === 'exact') ?? places[0];
  if (!place) return null;
  const next = textAt(contract, place).slice(place.end);
  const others = places.map((item) => textAt(contract, item).slice(item.end));

  let length = 0;
  while (length < next.length && others.every((text) => text[length]?.toLowerCase() === next[length]?.toLowerCase())) length++;
  let common = next.slice(0, length);
  // Never suggest half a word.
  if (others.some((text) => /^[\p{L}\p{N}]/u.test(text.slice(length)))) common = common.replace(/[\p{L}\p{N}]+$/u, '');
  common = common.replace(/[\s,;:(“"–—-]+$/u, '');
  return common === '' ? null : place.text + common;
}

function compareContracts(files: UploadedFile[], contracts: Contract[], places: Claim[], readings: Reading[]): Variant[][] {
  const [reference] = contracts;
  if (!reference) return [];
  const values = readings.map((reading) => reading.values);
  const referenceLines = labelLines(reference, places);
  const lines: Line[][] = contracts.map((contract, position) =>
    position === 0 ? referenceLines : labelLines(contract, claimPlaces(contract, values[position] ?? new Map()), referenceLines));

  const variants = compareLines(contracts, lines, values);
  files.forEach(({ name }, position) => {
    if (hasMovedParagraphs(variants, position)) throw differentLayout(name);
  });
  const problem = readings.find((reading) => reading.problem)?.problem;
  if (problem) throw problem;
  checkSameLabels(variants, contracts, files.map(({ name }) => name));
  return variants;
}

const differentLayout = (file: string) =>
  new ContractError('DIFFERENT_LAYOUT', `${file} is not laid out like your first contract. Please remove it and try again.`, { file });

/** The numbers and months in a text. */
const numbersIn = (text: string) =>
  (text.match(/\d+|\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\b/g) ?? []).join();

function toClause(variants: Variant[], contracts: Contract[], files: UploadedFile[], choices: ClauseChoice[]): Clause {
  const { part, index } = variants[0]?.line ?? { part: '', index: 0 };
  const picked = choices.findLast((item) => item.part === part && item.index === index)?.contract;
  const variant = variants.find(({ contracts: users }) => picked !== undefined && users.includes(picked));
  return {
    part,
    index,
    texts: variants.map(({ line, contracts: users }) => {
      const [first = 0] = users;
      const contract = contracts[first];
      return {
        contract: first,
        text: line.text,
        original: contract ? textAt(contract, line) : '',
        files: users.map((position) => files[position]?.name ?? ''),
      };
    }),
    choice: variant?.contracts[0] ?? null,
    looksLikeValue: variants.some(({ line }) => numbersIn(line.text) !== numbersIn(variants[0]?.line.text ?? '')),
  };
}

// ---------------------------------------------------------------------------
// Reading the uploaded files
// ---------------------------------------------------------------------------

const TRACKED_CHANGE = /<w:(?:ins|del|moveFrom|moveTo|cellIns|cellDel|cellMerge|numberingChange|\w+PrChange|tblGridChange)[\s/>]/;
const CONTENT_CONTROL = /<w:sdt[\s>]/;
const WORD_PART = /^word\/[^/]+\.xml$/;

/** Reads every file. The others get the paragraph numbers of the first, because blank lines can differ. */
function readContracts(files: UploadedFile[]): Contract[] {
  const contracts = files.map(readUpload);
  const [reference] = contracts;
  return contracts.map((contract, position) => {
    const hasSameLayout = contract.paragraphs.length === reference?.paragraphs.length
      && contract.paragraphs.every(({ part }, i) => part === reference.paragraphs[i]?.part);
    if (!hasSameLayout) throw differentLayout(files[position]?.name ?? '');
    return { ...contract, paragraphs: contract.paragraphs.map((item, i) => ({ ...item, index: reference.paragraphs[i]?.index ?? item.index })) };
  });
}

function readUpload({ name, content }: UploadedFile): Contract {
  let contract: Contract;
  let xml: string;
  try {
    contract = readContract(content);
    xml = Object.values(unzipSync(content, { filter: (part) => WORD_PART.test(part.name) })).map((part) => strFromU8(part)).join('\n');
  } catch (cause) {
    throw new ContractError('NOT_A_WORD_FILE', `${name} could not be read as a Word document (.docx).`, { file: name, cause });
  }
  if (TRACKED_CHANGE.test(xml)) {
    throw new ContractError('HAS_TRACKED_CHANGES', `${name} has tracked changes. Accept or reject them in Word, then add the file again.`, { file: name });
  }
  if (CONTENT_CONTROL.test(xml)) {
    throw new ContractError('HAS_CONTENT_CONTROLS', `${name} has form fields made in Word. Remove them in Word, then add the file again.`, { file: name });
  }
  return contract;
}

// ---------------------------------------------------------------------------
// What the company has used so far
// ---------------------------------------------------------------------------

function companyData(values: Values[]): NewCompanyData {
  const projects: Project[] = [];
  const pastContracts: CompanyData['pastContracts'] = [];
  for (const contract of values) {
    const read = (code: string) => contract.get(code) ?? null;
    const name = read('project_name');
    const number = read('project_number');
    const subcontractNumber = read('scope_contract_number');

    let project = projects.find((item) => isSameProject(item, { name, number }));
    if (!project) {
      project = { name, number, address: read('project_location_address'), owner: read('project_owner_name'), highestSubcontractNumber: null };
      projects.push(project);
    }
    project.highestSubcontractNumber = highestNumber(project.highestSubcontractNumber, subcontractNumber);

    const value = read('scope_retainage_percentage');
    if (value) pastContracts.push({ number: subcontractNumber, project: project.name, retainage: value });
  }
  return { projects, pastContracts };
}
