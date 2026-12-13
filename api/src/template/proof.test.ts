import { readFileSync } from 'node:fs';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, test } from 'vitest';
import { catalog } from '../catalog/catalog.ts';
import { ContractError, type Difference } from '../contract/errors.ts';
import type { TemplatePlace } from './filler.ts';
import type { Form } from '../contract/finder.ts';
import { expectedContract, proveOutput, proveTemplate, type TemplateProof } from './proof.ts';
import { readContract } from '../contract/reader.ts';

// The template here is made by replacing text in the XML, without SuperDoc and without setup.ts, so
// these tests do not depend on the code that the proof has to check.

const BODY = 'word/document.xml';
const HEADER = 'word/header1.xml';
const FOOTER = 'word/footer1.xml';
const PROPERTIES = 'docProps/core.xml';
const TITLE = 'Subcontract [Subcontract Number]';

const readSample = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../.claude/context/challenge/docs/subcontract-${name}.docx`, import.meta.url)));

/** Replaces raw XML in one part. Fails if the text to replace is not there. */
function editPart(file: Uint8Array, part: string, from: string, to: string): Uint8Array {
  const files = unzipSync(file);
  const xml = strFromU8(files[part]!);
  expect(xml, `fixture: ${part} has no ${from}`).toContain(from);
  files[part] = strToU8(xml.replaceAll(from, () => to));
  return zipSync(files, { level: 0 });
}

const VALUES = new Map([
  ['selling_company_name', 'Palmetto Drywall & Framing Co.'],
  ['selling_company_issuing_office_address', '1925 Old Tampa Highway, Lakeland, FL 33815'],
  ['selling_company_license_number', 'CBC1261544'],
  ['selling_company_default_signer_name', 'Angela Brooks-Whitfield'],
  ['selling_company_default_signer_title', 'Managing Member'],
  ['project_name', 'Lakewood Elementary School Addition'],
  ['project_number', 'NB-2026-047'],
  ['project_location_address', '8800 Lakewood Ranch Road, Sarasota, FL 34240'],
  ['project_owner_name', 'Coastal County School Board'],
  ['project_estimated_start_date', 'June 1, 2026'],
  ['project_estimated_end_date', 'October 30, 2026'],
  ['scope_name', 'Metal Framing and Drywall Work'],
  ['scope_description',
    'Cold-formed metal stud framing, gypsum board partitions and ceilings, acoustical insulation, taping and ' +
    'finishing to Level 4, and fire-rated assemblies for the new two-story classroom wing, as shown on drawings ' +
    'A-201 through A-240.'],
  ['scope_contract_number', 'NB-2026-047-SC-005'],
  ['scope_amount', '$412,750.00'],
  ['scope_retainage_percentage', 'five percent (5%)'],
  ['scope_effective_date', 'May 11, 2026'],
]);

/** Every text to replace, the subcontract number before the project number that it contains. */
const TEXTS: [code: string, form: Form, text: string][] = [
  ['scope_contract_number', 'exact', 'NB-2026-047-SC-005'],
  ['selling_company_name', 'uppercase', 'PALMETTO DRYWALL & FRAMING CO.'],
  ['scope_effective_date', 'shortDate', '05/11/2026'],
  ['scope_amount', 'words', 'Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars'],
  ...[...VALUES].filter(([code]) => code !== 'scope_contract_number')
    .map(([code, value]): [string, Form, string] => [code, 'exact', value]),
];

const labelOf = (code: string) => `[${catalog.find((field) => field.code === code)!.label}]`;
const inXml = (text: string) => text.replaceAll('&', '&amp;');

const source = readSample('palmetto-drywall');
const contract = readContract(source);

/** The finished template, and its places, found by replacing each text by a label one by one. */
const { file: template, places } = (() => {
  const files = unzipSync(source);
  for (const part of [BODY, HEADER, FOOTER, PROPERTIES]) {
    files[part] = strToU8(TEXTS.reduce((xml, [code, , text]) => xml.replaceAll(inXml(text), () => labelOf(code)), strFromU8(files[part]!)));
  }
  const file = zipSync(files, { level: 0 });

  const places = readContract(file).paragraphs.flatMap(({ part, index, text }) => {
    const original = contract.paragraphs.find((item) => item.part === part && item.index === index)!.text;
    return [...text.matchAll(/\[[^\]]+\]/g)].map((match): TemplatePlace => {
      const options = TEXTS.filter(([code, , value]) => labelOf(code) === match[0] && original.includes(value));
      // The amount is the only value with two forms in one paragraph: first in words, then in figures.
      const [code, form] = options.length === 1 || text.indexOf(match[0]) === match.index ? options[0]! : options[1]!;
      return { part, index, start: match.index, end: match.index + match[0].length, text: match[0], code, form };
    });
  });
  return { file, places };
})();

/** The differences that were reported, or an empty list when the proof passes. */
function differencesOf(prove: () => void): Difference[] {
  try {
    prove();
  } catch (error) {
    expect(error).toBeInstanceOf(ContractError);
    expect((error as ContractError).code).toBe('WORDING_CHANGED');
    expect((error as ContractError).details.differences).not.toEqual([]);
    return (error as ContractError).details.differences!;
  }
  return [];
}

const proof = (changes: Partial<TemplateProof> = {}) =>
  differencesOf(() => proveTemplate({
    file: template, title: TITLE, places, contracts: [{ contract, values: VALUES }], pickedClauses: [], ...changes,
  }));

const paragraphsOf = (differences: Difference[]) => [...new Set(differences.map(({ part, index }) => `${part}[${index}]`))];
const textOf = (index: number) => contract.paragraphs.find((item) => item.part === BODY && item.index === index)!.text;

/** The XML of one whole body paragraph that contains this text. */
function paragraphXml(file: Uint8Array, text: string): string {
  const paragraphs = strFromU8(unzipSync(file)[BODY]!).match(/<w:p[ >](?:(?!<\/w:p>)[^])*<\/w:p>/g) ?? [];
  const found = paragraphs.filter((item) => item.includes(text));
  expect(found, `fixture: "${text}" is in one paragraph`).toHaveLength(1);
  return found[0]!;
}

test('fixture: the template has the 30 places and no difference', () => {
  expect(places).toHaveLength(30);
  expect(proof()).toEqual([]);
});

describe('proveTemplate', () => {
  test('an untouched contract given as the template reports every place and the title', () => {
    const differences = proof({ file: source });

    const withPlaces = new Set(places.map(({ part, index }) => `${part}[${index}]`));
    expect(paragraphsOf(differences)).toEqual(expect.arrayContaining([...withPlaces, 'title[0]']));
    for (const { part, index, text } of places) {
      expect(differences, `${part}[${index}] ${text}`).toContainEqual(expect.objectContaining({ part, index, expected: text }));
    }
  });

  test.each([
    ['body', BODY, 'Time is of the essence', 'Time is not of the essence'],
    ['body, in case only', BODY, 'Time is of the essence', 'Time is of the Essence'],
    ['body, one space more', BODY, 'Time is of the essence', 'Time  is of the essence'],
    ['table', BODY, 'License', 'Licence'],
    ['header', HEADER, 'NORTHGATE BUILDERS, INC.', 'NORTHGATE BUILDERS INC.'],
    ['footer', FOOTER, 'Subcontractor Initials', 'Contractor Initials'],
  ])('a changed word is reported: %s', (_case, part, from, to) => {
    const differences = proof({ file: editPart(template, part, from, to) });

    expect(differences.length).toBeGreaterThan(0);
    expect(differences.every((difference) => difference.part === part)).toBe(true);
  });

  test('a removed paragraph is reported', () => {
    expect(proof({ file: editPart(template, BODY, paragraphXml(template, 'Time is of the essence'), '') })).not.toEqual([]);
  });

  test('a removed last paragraph is reported', () => {
    const files = unzipSync(template);
    const xml = strFromU8(files[BODY]!);
    files[BODY] = strToU8(xml.slice(0, xml.lastIndexOf('<w:p>')) + xml.slice(xml.lastIndexOf('</w:p>') + '</w:p>'.length));
    const file = zipSync(files, { level: 0 });
    expect(readContract(file).paragraphs).toEqual(readContract(template).paragraphs.filter(({ part, index }) => part !== BODY || index !== 48));

    expect(paragraphsOf(proof({ file }))).toContain(`${BODY}[48]`);
  });

  test.each([
    ['in the middle', (xml: string) => `${xml}<w:p><w:r><w:t>Added clause.</w:t></w:r></w:p>`],
    ['twice the same', (xml: string) => xml + xml],
    ['a blank line, which moves the places', (xml: string) => `<w:p/>${xml}`],
  ])('an added paragraph is reported: %s', (_case, add) => {
    const paragraph = paragraphXml(template, 'Time is of the essence');

    expect(proof({ file: editPart(template, BODY, paragraph, add(paragraph)) })).not.toEqual([]);
  });

  // The reader returns the header last.
  test('a paragraph added after the last one is reported', () => {
    const file = editPart(template, HEADER, '</w:hdr>', '<w:p><w:r><w:t>Added line.</w:t></w:r></w:p></w:hdr>');

    expect(proof({ file })).toContainEqual({ part: HEADER, index: 2, expected: null, found: 'Added line.' });
  });

  test('two swapped paragraphs are reported', () => {
    const [first, second] = [paragraphXml(template, 'Time is of the essence'), paragraphXml(template, '5.1 Before starting')];
    const swapped = editPart(editPart(editPart(template, BODY, first, '<!--1-->'), BODY, second, first), BODY, '<!--1-->', second);

    expect(paragraphsOf(proof({ file: swapped }))).toEqual(expect.arrayContaining([`${BODY}[23]`, `${BODY}[29]`]));
  });

  test.each(TEXTS)('a value that was not replaced is reported: %s, %s', (code, form, text) => {
    const [place] = places.filter((item) => item.code === code && item.form === form);
    const label = labelOf(code);
    const whole = strFromU8(unzipSync(template)[place!.part]!);
    const files = unzipSync(template);
    // Puts the old value back in the first place with this label and form.
    const position = places.filter((item) => item.part === place!.part && item.text === label).indexOf(place!);
    let seen = -1;
    files[place!.part] = strToU8(whole.replaceAll(label, () => (++seen === position ? inXml(text) : label)));
    const differences = proof({ file: zipSync(files, { level: 0 }) });

    expect(differences).toContainEqual(expect.objectContaining({ part: place!.part, index: place!.index, expected: label }));
  });

  // Here the filled template equals the contract, so only the search for old values can notice it.
  test.each(TEXTS.filter(([code]) => code !== 'selling_company_default_signer_title'))(
    'a value that nobody marked as a place is reported: %s, %s', (code, form, text) => {
      const added = `See ${text} today.`;
      const changed = {
        ...contract,
        paragraphs: contract.paragraphs.map((item) => (item.part === BODY && item.index === 27 ? { ...item, text: added } : item)),
      };
      const files = unzipSync(template);
      files[BODY] = strToU8(strFromU8(files[BODY]!).replace(paragraphXml(template, '4.2 Contractor'), () =>
        `<w:p><w:r><w:t>${inXml(added)}</w:t></w:r></w:p>`));

      expect(proof({ file: zipSync(files, { level: 0 }), contracts: [{ contract: changed, values: VALUES }] }))
        .toContainEqual({ part: BODY, index: 27, expected: null, found: text });
      expect(form).toBeTruthy();
    },
  );

  test('a seller title that nobody marked as a place is reported', () => {
    const code = 'selling_company_default_signer_title';
    const differences = proof({
      file: editPart(template, BODY, labelOf(code), 'Managing Member'),
      places: places.filter((place) => place.code !== code),
    });

    expect(differences).toEqual([{ part: BODY, index: 47, expected: null, found: 'Managing Member' }]);
  });

  test.each([
    ['another label', labelOf('project_owner_name')],
    ['a label with a typing mistake', '[Project Nam]'],
    ['no label', ''],
  ])('%s in a place is reported', (_case, text) => {
    expect(paragraphsOf(proof({ file: editPart(template, HEADER, labelOf('project_name'), text) }))).toEqual([`${HEADER}[1]`]);
  });

  test('every contract is checked, not only the first', () => {
    const second = { ...contract, paragraphs: contract.paragraphs.map((item) => ({ ...item, text: item.text.replace('essence', 'Essence') })) };

    expect(paragraphsOf(proof({ contracts: [{ contract, values: VALUES }, { contract: second, values: VALUES }] }))).toEqual([`${BODY}[23]`]);
  });

  describe('when the user picked a text for paragraph 27', () => {
    const picked = 'PICKED CLAUSE';
    const file = editPart(template, BODY, paragraphXml(template, '4.2 Contractor'), `<w:p><w:r><w:t>${picked}</w:t></w:r></w:p>`);
    const other = {
      ...contract,
      paragraphs: contract.paragraphs.map((item) => (item.part === BODY && item.index === 27 ? { ...item, text: picked } : item)),
    };
    const contracts = [{ contract, values: VALUES }, { contract: other, values: VALUES }];

    test('the contract with the other text may differ there', () => {
      expect(proof({ file, contracts, pickedClauses: [{ part: BODY, index: 27, contracts: [1] }] })).toEqual([]);
    });

    test('the contract that uses the picked text may not', () => {
      expect(paragraphsOf(proof({ file, contracts, pickedClauses: [{ part: BODY, index: 27, contracts: [0] }] }))).toEqual([`${BODY}[27]`]);
    });

    test('a contract with the other text may not differ anywhere else', () => {
      const alsoChanged = { ...contract, paragraphs: contract.paragraphs.map((item) => ({ ...item, text: item.text.replace('essence', 'Essence') })) };
      const changedContracts = [{ contract: alsoChanged, values: VALUES }, contracts[1]!];

      expect(paragraphsOf(proof({ file, contracts: changedContracts, pickedClauses: [{ part: BODY, index: 27, contracts: [1] }] })))
        .toEqual([`${BODY}[23]`]);
    });
  });

  test.each([
    ['an old number', 'Subcontract NB-2026-047-SC-005'],
    ['another text', 'Agreement [Subcontract Number]'],
    ['nothing', ''],
  ])('a template title with %s is reported', (_case, title) => {
    const differences = proof({ file: editPart(template, PROPERTIES, TITLE, title) });

    expect(differences).toContainEqual({ part: 'title', index: 0, expected: TITLE, found: title });
  });

  // D43: the app always replaces the title, so the one in a past contract does not matter.
  test.each([
    ['empty', ''],
    ['outdated', 'Subcontract NB-2025-012-SC-003'],
  ])('D43: a past contract with an %s title is accepted', (_case, title) => {
    expect(proof({ contracts: [{ contract: { ...contract, title }, values: VALUES }] })).toEqual([]);
  });
});

/** Splits a text in two, so that the first half ends with a space that nothing protects. */
const withEdgeSpace = (part: string, text: string) =>
  editPart(template, part, text, text.replace(' ', ' </w:t></w:r><w:r><w:t>'));

describe('spaces that Word would drop', () => {
  test.each([
    ['body', withEdgeSpace(BODY, 'Time is of the essence')],
    ['header', withEdgeSpace(HEADER, 'NORTHGATE BUILDERS')],
    ['footer', withEdgeSpace(FOOTER, 'Subcontractor Initials')],
  ])('a lost xml:space is reported by both proofs: %s', (_case, file) => {
    // Our reader still sees the space, so the text alone looks right.
    expect(readContract(file)).toEqual(readContract(template));

    expect(proof({ file })).not.toEqual([]);
    expect(differencesOf(() => proveOutput(file, readContract(file)))).not.toEqual([]);
  });

  test('a lost xml:space in a real contract is reported at its paragraph', () => {
    const file = editPart(source, BODY, '<w:t xml:space="preserve">Title: </w:t>', '<w:t>Title: </w:t>');

    expect(paragraphsOf(differencesOf(() => proveOutput(file, contract)))).toEqual([`${BODY}[45]`, `${BODY}[47]`]);
  });
});

describe('proveOutput: a filled contract', () => {
  const expected = expectedContract(readContract(template), places, VALUES);

  test('the template filled with the values of Palmetto equals Palmetto', () => {
    expect(expected).toEqual(contract);
    expect(differencesOf(() => proveOutput(source, expected))).toEqual([]);
  });

  test('a template that was not filled is reported at every place', () => {
    const found = paragraphsOf(differencesOf(() => proveOutput(template, expected)));

    expect(found.sort()).toEqual([...new Set(places.map(({ part, index }) => `${part}[${index}]`)), 'title[0]'].sort());
  });

  test.each([
    ['a changed legal word', BODY, 'Time is of the essence', 'Time is not of the essence', `${BODY}[23]`],
    ['a wrong title', PROPERTIES, 'NB-2026-047-SC-005', 'NB-2026-047-SC-006', 'title[0]'],
    ['an empty title', PROPERTIES, 'Subcontract NB-2026-047-SC-005', '', 'title[0]'],
    ['a wrong retainage', BODY, 'five percent (5%)', 'ten percent (10%)', `${BODY}[26]`],
  ])('%s is reported', (_case, part, from, to, where) => {
    expect(paragraphsOf(differencesOf(() => proveOutput(editPart(source, part, from, to), expected)))).toEqual([where]);
  });

  test.each([
    ['a blank line in the middle', BODY, paragraphXml(source, '5.1 Before starting'), (xml: string) => `<w:p/>${xml}`],
    ['a line after the last one', HEADER, '</w:hdr>', (xml: string) => `<w:p><w:r><w:t>Added line.</w:t></w:r></w:p>${xml}`],
  ])('%s is reported', (_case, part, xml, add) => {
    expect(differencesOf(() => proveOutput(editPart(source, part, xml, add(xml)), expected))).not.toEqual([]);
  });

  test('a field without a value keeps its label', () => {
    const withoutNumber = new Map([...VALUES].filter(([code]) => code !== 'scope_contract_number'));
    const result = expectedContract(readContract(template), places, withoutNumber);

    expect(result.title).toBe(TITLE);
    expect(result.paragraphs.filter(({ text }) => text.includes('[Subcontract Number]'))).toHaveLength(2);
    expect(result.paragraphs.find(({ part, index }) => part === BODY && index === 26)?.text).toBe(textOf(26));
  });
});
