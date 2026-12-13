import { strFromU8, unzipSync } from 'fflate';
import { ContractError, type Difference } from '../contract/errors.ts';
import { fillText, type TemplatePlace } from './filler.ts';
import { findPlaces } from '../contract/finder.ts';
import { readContract, type Contract } from '../contract/reader.ts';

// Every check starts from the output file, read with our own reader, and not from what SuperDoc
// reports. The values and the picked clauses do come from the comparison, which must stop the setup
// when it cannot read a value safely.

export interface TemplateProof {
  /** The template file to prove. */
  file: Uint8Array;
  /** Its title, such as "Subcontract [Subcontract Number]". */
  title: string;
  places: TemplatePlace[];
  /** Every uploaded contract with its own values. */
  contracts: { contract: Contract; values: ReadonlyMap<string, string> }[];
  /** Paragraphs where the user picked a text, and the contracts that use it. Only the others may differ there. */
  pickedClauses: { part: string; index: number; contracts: number[] }[];
}

const SELLER_TITLE = 'selling_company_default_signer_title';
const NUMBER_LABEL = '[Subcontract Number]';

/** Proves that only the marked values change, and that none of them is left. Throws WORDING_CHANGED. */
export function proveTemplate({ file, title, places, contracts, pickedClauses }: TemplateProof): void {
  const template = readContract(file);
  const problems = [...findUnprotectedSpaces(file), ...findMissingLabels(template, places)];
  if (template.title !== title) problems.push({ part: 'title', index: 0, expected: title, found: template.title });

  contracts.forEach(({ contract, values }, position) => {
    const isPickedAway = ({ part, index }: Difference) =>
      pickedClauses.some((clause) => clause.part === part && clause.index === index && !clause.contracts.includes(position));
    const filled = expectedContract(template, places, values);
    // The old title of a past contract does not matter, because the app always replaces it (D43).
    problems.push(...findDifferences({ ...contract, title: filled.title }, filled).filter((difference) => !isPickedAway(difference)));
    problems.push(...findLeftovers(template, places, values));
  });
  throwIfAny(problems);
}

/** Proves that an output file has exactly the expected text. Throws WORDING_CHANGED. */
export function proveOutput(file: Uint8Array, expected: Contract): void {
  throwIfAny([...findDifferences(expected, readContract(file)), ...findUnprotectedSpaces(file)]);
}

/** What the template must say once it is filled. A field without a value keeps its label. */
export function expectedContract(template: Contract, places: TemplatePlace[], values: ReadonlyMap<string, string>): Contract {
  return {
    title: template.title.replace(NUMBER_LABEL, (label) => values.get('scope_contract_number') ?? label),
    paragraphs: template.paragraphs.map((paragraph) => {
      const here = places.filter(({ part, index }) => part === paragraph.part && index === paragraph.index);
      return { ...paragraph, text: fillText(paragraph.text, here, values) };
    }),
  };
}

function findDifferences(expected: Contract, found: Contract): Difference[] {
  const differences: Difference[] = [];
  if (expected.title !== found.title) {
    differences.push({ part: 'title', index: 0, expected: expected.title, found: found.title });
  }
  const count = Math.max(expected.paragraphs.length, found.paragraphs.length);
  for (let i = 0; i < count; i++) {
    const [a, b] = [expected.paragraphs[i], found.paragraphs[i]];
    if (a?.part === b?.part && a?.index === b?.index && a?.text === b?.text) continue;
    const { part, index } = a ?? b ?? { part: '', index: 0 };
    differences.push({ part, index, expected: a?.text ?? null, found: b?.text ?? null });
  }
  return differences;
}

function findMissingLabels(template: Contract, places: TemplatePlace[]): Difference[] {
  return places.flatMap(({ part, index, start, end, text }) => {
    const paragraph = template.paragraphs.find((item) => item.part === part && item.index === index);
    const found = paragraph?.text.slice(start, end) ?? null;
    return found === text ? [] : [{ part, index, expected: text, found }];
  });
}

/** Old values that are still somewhere in the template, including its title. */
function findLeftovers(template: Contract, places: TemplatePlace[], values: ReadonlyMap<string, string>): Difference[] {
  // Labels are removed first, because a value could be part of one, such as "Project".
  const blank = {
    ...template,
    paragraphs: [
      { part: 'title', index: 0, text: template.title.replace(NUMBER_LABEL, '[]') },
      ...template.paragraphs.map((paragraph) => ({
        ...paragraph,
        text: places
          .filter(({ part, index }) => part === paragraph.part && index === paragraph.index)
          .toSorted((a, b) => b.start - a.start)
          .reduce((text, { start, end }) => `${text.slice(0, start)}[]${text.slice(end)}`, paragraph.text),
      })),
    ],
  };
  return [...values].flatMap(([code, value]) => {
    // Once the seller's title line has its label, the other title line is Northgate's, and both
    // signers can have the same title.
    if (code === SELLER_TITLE && places.some((place) => place.code === code)) return [];
    return findPlaces(blank, code, value).map(({ part, index, text }) => ({ part, index, expected: null, found: text }));
  });
}

const WORDING_PART = /^word\/(?:document|header\d*|footer\d*)\.xml$/;

/** Word drops spaces at the edges of a text that is not marked with xml:space, which joins two words. */
function findUnprotectedSpaces(file: Uint8Array): Difference[] {
  const parts = unzipSync(file, { filter: ({ name }) => WORDING_PART.test(name) });
  return Object.entries(parts).flatMap(([part, content]) => {
    const xml = strFromU8(content);
    return [...xml.matchAll(/<w:t(\s[^>]*)?>([^<]*)<\/w:t>/g)]
      .filter(([, attributes = '', text = '']) => /^\s|\s$/.test(text) && !/xml:space\s*=\s*["']preserve["']/.test(attributes))
      .map((match) => {
        const index = (xml.slice(0, match.index).match(/<w:p[\s/>]/g)?.length ?? 0) - 1;
        return { part, index, expected: match[2] ?? '', found: match[2]?.trim() ?? '' };
      });
  });
}

function throwIfAny(differences: Difference[]): void {
  if (differences.length === 0) return;
  throw new ContractError(
    'WORDING_CHANGED',
    'The wording check found a difference, so nothing was saved.',
    { differences },
  );
}
