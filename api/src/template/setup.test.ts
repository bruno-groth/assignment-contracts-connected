import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import type { ContractError, ContractErrorCode } from '../contract/errors.ts';
import { fillContract } from './filler.ts';
import { readContract } from '../contract/reader.ts';
import {
  createTemplate, reviewSetup,
  type Answers, type PlaceChoice, type Review, type SavedSetup, type UploadedFile,
} from './setup.ts';

// The real filler runs, unless a test replaces one call to damage the result.
vi.mock('./filler.ts', async (load) => {
  const filler = await load<typeof import('./filler.ts')>();
  return { ...filler, fillContract: vi.fn(filler.fillContract) };
});

const BODY = 'word/document.xml';
const HEADER = 'word/header1.xml';
const FOOTER = 'word/footer1.xml';
const PROPERTIES = 'docProps/core.xml';
const TITLE = 'Subcontract [Subcontract Number]';

const RIVERSIDE = {
  project_name: 'Riverside Medical Office Building',
  project_number: 'NB-2026-031',
  project_location_address: '2200 W. Kennedy Blvd, Tampa, FL 33609',
  project_owner_name: 'Riverside Health Partners, LLC',
  scope_retainage_percentage: 'ten percent (10%)',
};

const VALUES = {
  palmetto: {
    selling_company_name: 'Palmetto Drywall & Framing Co.',
    selling_company_issuing_office_address: '1925 Old Tampa Highway, Lakeland, FL 33815',
    selling_company_license_number: 'CBC1261544',
    selling_company_default_signer_name: 'Angela Brooks-Whitfield',
    selling_company_default_signer_title: 'Managing Member',
    project_name: 'Lakewood Elementary School Addition',
    project_number: 'NB-2026-047',
    project_location_address: '8800 Lakewood Ranch Road, Sarasota, FL 34240',
    project_owner_name: 'Coastal County School Board',
    project_estimated_start_date: 'June 1, 2026',
    project_estimated_end_date: 'October 30, 2026',
    scope_name: 'Metal Framing and Drywall Work',
    scope_description:
      'Cold-formed metal stud framing, gypsum board partitions and ceilings, acoustical insulation, taping and ' +
      'finishing to Level 4, and fire-rated assemblies for the new two-story classroom wing, as shown on drawings ' +
      'A-201 through A-240.',
    scope_contract_number: 'NB-2026-047-SC-005',
    scope_amount: '$412,750.00',
    scope_retainage_percentage: 'five percent (5%)',
    scope_effective_date: 'May 11, 2026',
  },
  summit: {
    ...RIVERSIDE,
    selling_company_name: 'Summit Ridge Electric, LLC',
    selling_company_issuing_office_address: '410 Industrial Parkway, Unit B, Brandon, FL 33511',
    selling_company_license_number: 'EC13008421',
    selling_company_default_signer_name: 'Maria L. Santos',
    selling_company_default_signer_title: 'President',
    project_estimated_start_date: 'April 6, 2026',
    project_estimated_end_date: 'December 18, 2026',
    scope_name: 'Electrical Work',
    scope_description:
      'Complete electrical systems for the four-story medical office building, including the main switchgear, power ' +
      'distribution, branch circuits, lighting and lighting controls, emergency generator connection, fire alarm ' +
      'rough-in and all associated testing, as shown on drawings E-001 through E-412.',
    scope_contract_number: 'NB-2026-031-SC-014',
    scope_amount: '$1,284,500.00',
    scope_effective_date: 'March 2, 2026',
  },
  gulfstream: {
    ...RIVERSIDE,
    selling_company_name: 'Gulfstream Mechanical Services, Inc.',
    selling_company_issuing_office_address: '77 Commerce Way, Clearwater, FL 33760',
    selling_company_license_number: 'CMC1250937',
    selling_company_default_signer_name: 'Thomas J. Oyelaran',
    selling_company_default_signer_title: 'Chief Executive Officer',
    project_estimated_start_date: 'April 20, 2026',
    project_estimated_end_date: 'January 15, 2027',
    scope_name: 'HVAC Work',
    scope_description:
      'Heating, ventilation and air conditioning systems, including rooftop units, variable air volume boxes, ' +
      'ductwork, exhaust fans, building automation controls, testing, adjusting and balancing, as shown on drawings ' +
      'M-001 through M-305.',
    scope_contract_number: 'NB-2026-031-SC-022',
    scope_amount: '$956,200.00',
    scope_effective_date: 'March 9, 2026',
  },
};

type Sample = keyof typeof VALUES;
/** The samples do not have these. Null is the answer "Not in my contracts", needed when wording differs. */
const NOT_IN_SAMPLES = { selling_company_dba: null, selling_company_tin: null, scope_due_date: null };
type Code = keyof (typeof VALUES)['palmetto'] | keyof typeof NOT_IN_SAMPLES;
const SAMPLES = Object.keys(VALUES) as Sample[];
const SHARED = Object.keys(RIVERSIDE) as (keyof typeof RIVERSIDE)[];

const readSample = (name: string) =>
  new Uint8Array(readFileSync(new URL(`../../../.claude/context/challenge/docs/subcontract-${name}.docx`, import.meta.url)));
const FILES: Record<Sample, Uint8Array> = {
  palmetto: readSample('palmetto-drywall'),
  summit: readSample('summit-ridge-electric'),
  gulfstream: readSample('gulfstream-mechanical'),
};

const PARAGRAPH = /<w:p[ >](?:(?!<\/w:p>)[^])*<\/w:p>/g;

/** Replaces raw XML in one part. Fails if the text to replace is not there. */
function editPart(file: Uint8Array, part: string, from: string, to: string): Uint8Array {
  const files = unzipSync(file);
  const xml = strFromU8(files[part]!);
  expect(xml, `fixture: ${part} has no ${from}`).toContain(from);
  files[part] = strToU8(xml.replaceAll(from, () => to));
  return zipSync(files, { level: 0 });
}

/** Changes the XML of one paragraph of the body, by its position in the file. */
function changeParagraph(file: Uint8Array, index: number, change: (xml: string) => string): Uint8Array {
  const files = unzipSync(file);
  let position = -1;
  files[BODY] = strToU8(strFromU8(files[BODY]!).replace(PARAGRAPH, (xml) => (++position === index ? change(xml) : xml)));
  const changed = zipSync(files, { level: 0 });
  expect(textAt(changed, BODY, index), `fixture: paragraph ${index} did not change`).not.toBe(textAt(file, BODY, index));
  return changed;
}
const editParagraph = (file: Uint8Array, index: number, from: string, to: string) =>
  changeParagraph(file, index, (xml) => xml.replace(from, () => to));
/** Replaces the whole text of a paragraph, without its formatting. */
const rewriteParagraph = (file: Uint8Array, index: number, text: string) =>
  changeParagraph(file, index, () => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`);

const upload = (sample: Sample, content = FILES[sample]): UploadedFile => ({ name: `${sample}.docx`, content });
const uploads = (...samples: Sample[]) => samples.map((sample) => upload(sample));

/** The answers for a first contract. A changed value of undefined leaves the field without an answer. */
function answersFor(sample: Sample, changes: Partial<Record<Code, string | null | undefined>> = {}): Answers {
  const fields = Object.entries({ ...VALUES[sample], ...changes });
  return { fields: fields.flatMap(([code, sourceText]) => (sourceText === undefined ? [] : [{ code, sourceText }])) };
}

const field = (review: Review, code: Code) => review.fields.find((item) => item.code === code)!;
const textAt = (file: Uint8Array, part: string, index: number) =>
  readContract(file).paragraphs.find((item) => item.part === part && item.index === index)?.text;

/** Throws when nothing was refused. */
async function refusal(work: () => unknown): Promise<ContractError> {
  try {
    await work();
  } catch (error) {
    return error as ContractError;
  }
  throw new Error('Expected an error, but there was none.');
}
const refusalToSave = (files: UploadedFile[], answers: Answers) => refusal(() => createTemplate(files, answers, 'Subcontract'));

/** Every text of every file in the package, with and without the XML tags between its characters. */
const packageTexts = (file: Uint8Array) =>
  Object.entries(unzipSync(file)).flatMap(([name, content]) => {
    const raw = strFromU8(content).replaceAll('&amp;', '&');
    return [{ name, text: raw }, { name, text: raw.replace(/<[^>]*>/g, '') }];
  });

/** All forms in which the samples write their values. */
const oldTexts = (sample: Sample) => [
  ...Object.entries(VALUES[sample]).filter(([code]) => code !== 'selling_company_default_signer_title').map(([, value]) => value),
  ...{
    palmetto: ['PALMETTO DRYWALL', 'Palmetto', '05/11/2026', 'Four Hundred Twelve Thousand', '412,750', 'Managing Member'],
    summit: ['SUMMIT RIDGE', 'Summit Ridge', '03/02/2026', 'One Million Two Hundred', '1,284,500'],
    gulfstream: ['GULFSTREAM', 'Gulfstream', '03/09/2026', 'Nine Hundred Fifty-Six Thousand', '956,200', 'Chief Executive Officer'],
  }[sample],
];

// The temporary folder of this file, so that other test files cannot leave anything in it.
const temporary = mkdtempSync(join(tmpdir(), 'setup-test-'));
const previousFolder = process.env.TMPDIR;
process.env.TMPDIR = temporary;
afterAll(() => {
  if (previousFolder === undefined) delete process.env.TMPDIR;
  else process.env.TMPDIR = previousFolder;
  rmSync(temporary, { recursive: true, force: true });
});

// A save takes seconds, so the tests share these.
const saved = {} as Record<Sample, SavedSetup>;
beforeAll(async () => {
  await Promise.all(SAMPLES.map(async (first) => {
    const files = [upload(first), ...uploads(...SAMPLES.filter((sample) => sample !== first))];
    saved[first] = await createTemplate(files, answersFor(first), 'Subcontract');
  }));
}, 60_000);

describe('a template from the three samples', () => {
  test('the first contract does not matter: same text, title and 30 places', () => {
    for (const sample of SAMPLES) {
      expect(readContract(saved[sample].file), sample).toEqual(readContract(saved.palmetto.file));
      expect(saved[sample].template.places, sample).toEqual(saved.palmetto.template.places);
    }
    expect(saved.palmetto.template.places).toHaveLength(30);
    expect(readContract(saved.palmetto.file).title).toBe(TITLE);
  });

  test.each([
    [BODY, 1, '[Scope Name]'],
    [BODY, 12, '[Subcontract Number]'],
    [BODY, 23,
      '3.1 Subcontractor shall commence the Work on [Start Date] and shall achieve Substantial Completion of the Work no ' +
      'later than [Completion Date]. Time is of the essence.'],
    [BODY, 26,
      '4.1 Subcontractor shall submit monthly applications for payment by the 25th day of each month. Progress payments ' +
      'shall be made less retainage of [Retainage] of each approved application.'],
    [BODY, 40, '[Subcontractor Name]'],
    [BODY, 45, 'Title: Vice President of Operations'],
    [BODY, 47, 'Title: [Subcontractor Signer Title]'],
    [BODY, 48, 'Date: [Effective Date]'],
    [HEADER, 0, 'NORTHGATE BUILDERS, INC.\t\tSubcontract No. [Subcontract Number]'],
    [HEADER, 1, '\tProject: [Project Name]'],
    [FOOTER, 0, '[Subcontractor Name]\tSubcontractor Initials: ________\tPage # of #'],
  ])('%s paragraph %i says: %s', (part, index, text) => {
    expect(textAt(saved.palmetto.file, part, index)).toBe(text);
  });

  test('every paragraph without a place is the same as in the contract', () => {
    const withPlace = new Set(saved.palmetto.template.places.map(({ part, index }) => `${part}${index}`));
    const fixed = (file: Uint8Array) => readContract(file).paragraphs.filter(({ part, index }) => !withPlace.has(`${part}${index}`));

    expect(fixed(saved.palmetto.file).length).toBeGreaterThan(25);
    for (const sample of SAMPLES) expect(fixed(saved.palmetto.file)).toEqual(fixed(FILES[sample]));
  });

  test.each(SAMPLES)('no old value is left anywhere in the package or in template.json: first contract %s', (first) => {
    const texts = [...packageTexts(saved[first].file), { name: 'template.json', text: JSON.stringify(saved[first].template) }];

    for (const sample of SAMPLES) {
      for (const old of oldTexts(sample)) {
        expect(texts.filter(({ text }) => text.includes(old)).map(({ name }) => name), old).toEqual([]);
      }
    }
    // "President" is also in Northgate's own title, so only the seller's line counts.
    expect(textAt(saved[first].file, BODY, 47)).toBe('Title: [Subcontractor Signer Title]');
  });

  test('the fingerprint is the SHA-256 of the file', () => {
    expect(saved.palmetto.template.fingerprint).toBe(createHash('sha256').update(saved.palmetto.file).digest('hex'));
  });

  test('the company data has the projects, the highest number and the retainage of each', () => {
    const { projects, pastContracts } = saved.summit.company;

    expect(projects).toEqual([
      { name: RIVERSIDE.project_name, number: 'NB-2026-031', address: RIVERSIDE.project_location_address, owner: RIVERSIDE.project_owner_name, highestSubcontractNumber: 'NB-2026-031-SC-022' },
      { name: VALUES.palmetto.project_name, number: 'NB-2026-047', address: VALUES.palmetto.project_location_address, owner: VALUES.palmetto.project_owner_name, highestSubcontractNumber: 'NB-2026-047-SC-005' },
    ]);
    expect(pastContracts).toEqual([
      { number: 'NB-2026-031-SC-014', project: RIVERSIDE.project_name, retainage: 'ten percent (10%)' },
      { number: 'NB-2026-047-SC-005', project: VALUES.palmetto.project_name, retainage: 'five percent (5%)' },
      { number: 'NB-2026-031-SC-022', project: RIVERSIDE.project_name, retainage: 'ten percent (10%)' },
    ]);
  });

  test.each(SAMPLES)('every field is found, only the optional ones are missing, and nothing has to be chosen: first contract %s', (first) => {
    const review = reviewSetup(uploads(first, ...SAMPLES.filter((sample) => sample !== first)), answersFor(first));

    expect(review.fields.filter(({ status }) => status !== 'found').map(({ code, optional }) => [code, optional])).toEqual([
      ['selling_company_dba', true], ['selling_company_tin', true], ['scope_due_date', true],
    ]);
    expect(review).toMatchObject({ sharedPlaces: [], clauses: [] });
  });

  test('no contract copy is left in the temporary folder', () => {
    expect(readdirSync(temporary)).toEqual([]);
  });
});

describe('when the filled file is wrong, no template is returned', () => {
  const files = uploads('palmetto', 'summit', 'gulfstream');
  const saveWith = (damaged: () => Uint8Array) => {
    vi.mocked(fillContract).mockImplementationOnce(async () => damaged());
    return refusalToSave(files, answersFor('palmetto'));
  };

  test('fixture: the undamaged template is accepted', async () => {
    vi.mocked(fillContract).mockImplementationOnce(async () => saved.palmetto.file);

    expect((await createTemplate(files, answersFor('palmetto'), 'Subcontract')).file).toBe(saved.palmetto.file);
  });

  test.each([
    ['an untouched contract', () => FILES.palmetto],
    ['a changed legal word', () => editPart(saved.palmetto.file, BODY, 'Time is of the essence', 'Time is not of the essence')],
    ['a leftover value', () => editPart(saved.palmetto.file, HEADER, '[Project Name]', VALUES.palmetto.project_name)],
    ["another contract's value", () => editPart(saved.palmetto.file, BODY, '[Project Owner]', RIVERSIDE.project_owner_name)],
    ['an old title', () => editPart(saved.palmetto.file, PROPERTIES, TITLE, 'Subcontract NB-2026-047-SC-005')],
  ])('%s', async (_case, damaged) => {
    expect(await saveWith(damaged)).toMatchObject({ code: 'WORDING_CHANGED' });
  });
});

describe('D43: the title of an uploaded contract is ignored', () => {
  test('without a subcontract number the new title is just "Subcontract"', async () => {
    const number = VALUES.palmetto.scope_contract_number;
    const withoutNumber = editPart(editPart(FILES.palmetto, BODY, number, '________'), HEADER, number, '________');
    const { file } = await createTemplate([upload('palmetto', withoutNumber)], answersFor('palmetto', { scope_contract_number: null }), 'Subcontract');

    expect(readContract(file).title).toBe('Subcontract');
    expect(packageTexts(file).filter(({ text }) => text.includes(number))).toEqual([]);
  }, 30_000);

  test.each([
    ['empty', ''],
    ['outdated', 'Subcontract NB-2025-012-SC-003'],
  ])('a contract with an %s title can be saved, first or not', async (_case, title) => {
    const palmetto = upload('palmetto', editPart(FILES.palmetto, PROPERTIES, 'Subcontract NB-2026-047-SC-005', title));

    for (const [files, first] of [[[palmetto, upload('summit')], 'palmetto'], [[upload('summit'), palmetto], 'summit']] as const) {
      vi.mocked(fillContract).mockImplementationOnce(async () => saved[first].file);
      const { file } = await createTemplate([...files], answersFor(first), 'Subcontract');
      expect(readContract(file).title).toBe(TITLE);
      expect(vi.mocked(fillContract).mock.lastCall?.[2]).toBe(TITLE);
    }
  });
});

describe('only Gulfstream and Summit Ridge, which share five values', () => {
  const files = uploads('gulfstream', 'summit');

  test('exactly those five are marked as not double-checked', () => {
    const review = reviewSetup(files, answersFor('gulfstream'));

    expect(review.fields.filter(({ status }) => status === 'not_double_checked').map(({ code }) => code).sort()).toEqual([...SHARED].sort());
  });

  test.each(SHARED)('leaving out %s blocks saving', async (code) => {
    const answers = answersFor('gulfstream', { [code]: undefined });

    expect(field(reviewSetup(files, answers), code)).toMatchObject({ status: 'not_found', sourceText: null });
    expect(await refusalToSave(files, answers)).toMatchObject({ code: 'FIELDS_MISSING', details: { fields: [code] } });
  });

  test('a value that is not in the contract counts as missing', async () => {
    expect(await refusalToSave(files, answersFor('gulfstream', { project_owner_name: 'Someone Else, LLC' })))
      .toMatchObject({ code: 'FIELDS_MISSING', details: { fields: ['project_owner_name'] } });
  });
});

describe('incomplete values', () => {
  const INCOMPLETE: [Sample, keyof (typeof VALUES)[Sample], string][] = [
    ['palmetto', 'selling_company_name', 'Palmetto Drywall & Framing Co'],
    ['summit', 'selling_company_name', 'Summit Ridge Electric'],
    ['summit', 'scope_name', 'Electrical'],
    ['palmetto', 'scope_description', VALUES.palmetto.scope_description.slice(0, -' through A-240.'.length)],
    ['palmetto', 'project_name', 'Lakewood Elementary School'],
    ['palmetto', 'project_location_address', '8800 Lakewood Ranch Road'],
    ['gulfstream', 'project_owner_name', 'Riverside Health Partners'],
  ];

  test.each(INCOMPLETE)('%s, %s: "%s" suggests the full value and blocks saving', async (sample, code, sourceText) => {
    const answers = answersFor(sample, { [code]: sourceText });

    expect(field(reviewSetup(uploads(sample), answers), code).suggestion).toBe(VALUES[sample][code]);
    expect(await refusalToSave(uploads(sample), answers)).toMatchObject({ code: 'NAME_NOT_CONFIRMED', details: { fields: [code] } });
  });

  test.each(INCOMPLETE)('%s, %s: keeping "%s" is an answer', (sample, code, sourceText) => {
    const answers = answersFor(sample);
    const fields = answers.fields.map((item) => (item.code === code ? { ...item, sourceText, keepAsIs: true } : item));

    expect(field(reviewSetup(uploads(sample), { ...answers, fields }), code)).toMatchObject({ sourceText, suggestion: null });
  });

  test.each(SAMPLES)('the full values of %s suggest nothing', (sample) => {
    expect(reviewSetup(uploads(sample), answersFor(sample)).fields.filter(({ suggestion }) => suggestion !== null)).toEqual([]);
  });
});

describe('the same value in two fields', () => {
  const NORTHGATE_TITLE = 'Vice President of Operations';
  const START = 'project_estimated_start_date';
  const EFFECTIVE = 'scope_effective_date';
  const SELLER_TITLE = 'selling_company_default_signer_title';
  const BUYER_TITLE = 'buying_company_default_signer_title';

  const sameDate = editPart(FILES.palmetto, BODY, 'June 1, 2026', 'May 11, 2026');
  const files = [upload('palmetto', editPart(sameDate, BODY, 'Managing Member', NORTHGATE_TITLE))];
  const answers = answersFor('palmetto', { [START]: 'May 11, 2026', [SELLER_TITLE]: NORTHGATE_TITLE });
  const review = reviewSetup(files, answers);

  // Which field each paragraph really belongs to.
  const RIGHT: Record<number, string> = { 2: EFFECTIVE, 23: START, 45: BUYER_TITLE, 46: EFFECTIVE, 47: SELLER_TITLE, 48: EFFECTIVE };
  const choices: PlaceChoice[] = review.sharedPlaces.map(({ part, index, start }) => ({ part, index, start, code: RIGHT[index]! }));

  test('every shared place is listed with its sentence and both fields, and nothing is chosen', () => {
    expect(review.sharedPlaces.map(({ index, options }) => [index, options.map(({ code }) => code).sort()])).toEqual([
      [2, [START, EFFECTIVE].sort()], [23, [START, EFFECTIVE].sort()], [45, [SELLER_TITLE, BUYER_TITLE].sort()],
      [46, [START, EFFECTIVE].sort()], [47, [SELLER_TITLE, BUYER_TITLE].sort()], [48, [START, EFFECTIVE].sort()],
    ]);
    expect(review.sharedPlaces.every(({ choice, sentence, text }) => choice === null && sentence.includes(text))).toBe(true);
  });

  test.each(choices.map((choice, position) => [choice.index, position]))('saving is blocked while paragraph %i has no field', async (_index, position) => {
    const placeChoices = choices.filter((_, i) => i !== position);

    expect(await refusalToSave(files, { ...answers, placeChoices })).toMatchObject({ code: 'PLACE_NOT_CHOSEN' });
  });

  test('a field that is not one of the options is not a choice', async () => {
    const placeChoices = choices.map((choice, i) => (i === 0 ? { ...choice, code: 'project_name' } : choice));

    expect(await refusalToSave(files, { ...answers, placeChoices })).toMatchObject({ code: 'PLACE_NOT_CHOSEN' });
  });

  test('saving is blocked when one of the fields gets no place at all', async () => {
    const placeChoices = choices.map((choice) => (choice.code === START ? { ...choice, code: EFFECTIVE } : choice));

    expect(await refusalToSave(files, { ...answers, placeChoices })).toMatchObject({ code: 'PLACE_NOT_CHOSEN', details: { fields: [START] } });
  });

  test('the finished template has the right label in each place', async () => {
    const { file, template } = await createTemplate(files, { ...answers, placeChoices: choices }, 'Subcontract');

    expect(readContract(file)).toEqual(readContract(saved.palmetto.file));
    expect(template.places).toEqual(saved.palmetto.template.places);
  }, 30_000);

  test('a shared value in another contract than the first needs no choice', () => {
    const other = reviewSetup([upload('summit'), ...files], answersFor('summit'));

    expect(other).toMatchObject({ sharedPlaces: [], clauses: [] });
  });
});

describe('clauses that differ', () => {
  const PLAIN = { from: 'Time is of the essence.', to: 'Time is strictly of the essence.' };
  const WITH_LABEL = { from: 'less retainage of ', to: 'less a retainage equal to ' };
  const changed = editPart(editPart(FILES.summit, BODY, PLAIN.from, PLAIN.to), BODY, WITH_LABEL.from, WITH_LABEL.to);
  const files = [upload('palmetto'), upload('summit', changed), upload('gulfstream')];
  const answers = answersFor('palmetto', NOT_IN_SAMPLES);

  test('both texts are offered with their files, and nothing is chosen', () => {
    const { clauses } = reviewSetup(files, answers);

    expect(clauses.map(({ part, index, choice }) => ({ part, index, choice }))).toEqual([
      { part: BODY, index: 23, choice: null }, { part: BODY, index: 26, choice: null },
    ]);
    const [plain, withLabel] = clauses;
    expect(plain!.texts.map((item) => item.files)).toEqual([['palmetto.docx', 'gulfstream.docx'], ['summit.docx']]);
    expect(plain!.texts[0]!.text).toContain(`[Completion Date]. ${PLAIN.from}`);
    expect(plain!.texts[1]!.text).toContain(`[Completion Date]. ${PLAIN.to}`);
    expect(plain!.texts[1]!.original).toBe(textAt(changed, BODY, 23));
    expect(withLabel!.texts.map(({ text }) => /less .*?\]/.exec(text)?.[0])).toEqual(['less retainage of [Retainage]', 'less a retainage equal to [Retainage]']);
  });

  test('no clause is shown while a field is missing', () => {
    expect(reviewSetup(files, answersFor('palmetto', { ...NOT_IN_SAMPLES, scope_name: undefined })).clauses).toEqual([]);
  });

  test.each([
    ['nothing is picked', []],
    ['only one of the two is picked', [{ part: BODY, index: 23, contract: 1 }]],
    ['a contract that does not exist is picked', [{ part: BODY, index: 23, contract: 1 }, { part: BODY, index: 26, contract: 9 }]],
  ])('saving is blocked when %s', async (_case, clauseChoices) => {
    expect(await refusalToSave(files, { ...answers, clauseChoices })).toMatchObject({ code: 'CLAUSE_NOT_CHOSEN' });
  });

  test("the picked texts are in the template exactly, and the rest is unchanged", async () => {
    const clauseChoices = [{ part: BODY, index: 23, contract: 1 }, { part: BODY, index: 26, contract: 1 }];
    const { file, template } = await createTemplate(files, { ...answers, clauseChoices }, 'Subcontract');

    const expected = readContract(saved.palmetto.file);
    expect(readContract(file)).toEqual({
      ...expected,
      paragraphs: expected.paragraphs.map((item) => ({ ...item, text: item.text.replace(PLAIN.from, PLAIN.to).replace(WITH_LABEL.from, WITH_LABEL.to) })),
    });
    expect(template.places).toHaveLength(30);
    for (const { part, index, start, end, text } of template.places) expect(textAt(file, part, index)?.slice(start, end)).toBe(text);
    expect(template.clauseChoices).toEqual([23, 26].map((index) => ({ part: BODY, index, text: textAt(file, BODY, index) })));
  }, 40_000);

  test("the first contract's texts can be picked too", async () => {
    vi.mocked(fillContract).mockImplementationOnce(async () => saved.palmetto.file);
    const clauseChoices = [{ part: BODY, index: 23, contract: 0 }, { part: BODY, index: 26, contract: 2 }];
    const { file } = await createTemplate(files, { ...answers, clauseChoices }, 'Subcontract');

    expect(readContract(file)).toEqual(readContract(saved.palmetto.file));
  });

  test('any other difference still fails', async () => {
    vi.mocked(fillContract).mockImplementationOnce(async () => editPart(saved.palmetto.file, BODY, 'Final payment', 'Last payment'));
    const clauseChoices = [{ part: BODY, index: 23, contract: 0 }, { part: BODY, index: 26, contract: 0 }];

    expect(await refusalToSave(files, { ...answers, clauseChoices })).toMatchObject({ code: 'WORDING_CHANGED' });
  });

  test('a typing mistake in the footer of the first contract is offered as a choice', () => {
    const first = upload('palmetto', editPart(FILES.palmetto, FOOTER, 'Subcontractor Initials', 'Subcontractor Initals'));
    const { clauses } = reviewSetup([first, ...uploads('summit', 'gulfstream')], answers);

    expect(clauses).toHaveLength(1);
    expect(clauses[0]).toMatchObject({ part: FOOTER, index: 0, choice: null });
  });

  test.each([
    ['in the payment clause, far from the amount', 'full and proper performance', 'complete performance', 21],
    ['in the payment clause, beside the amount', 'the sum of ', 'the lump sum of ', 21],
  ])('another wording %s is offered as a choice', (_case, from, to, index) => {
    const other = upload('summit', editPart(FILES.summit, BODY, from, to));
    const { clauses } = reviewSetup([upload('palmetto'), other], answers);

    expect(clauses.map((clause) => clause.index)).toEqual([index]);
  });

  test('another wording beside the retainage of the first contract is offered as a choice', () => {
    const first = upload('summit', editPart(FILES.summit, BODY, WITH_LABEL.from, WITH_LABEL.to));
    const { clauses } = reviewSetup([first, upload('palmetto')], answersFor('summit', NOT_IN_SAMPLES));

    expect(clauses.map((clause) => clause.index)).toEqual([26]);
  });

  describe('another wording beside the address', () => {
    const ADDRESS = ', with offices at </w:t>';
    const OLD = /Palmetto|Summit Ridge|Gulfstream|1925 Old Tampa|410 Industrial|77 Commerce/;

    test.each([
      ['with offices at: ', 'palmetto', 'summit', 'gulfstream'],
      ['whose address is ', 'palmetto', 'summit', 'gulfstream'],
      ['with offices at: ', 'summit', 'summit', 'gulfstream'],
      ['whose address is ', 'summit', 'summit', 'gulfstream'],
      ['whose address is ', 'gulfstream', 'summit', 'palmetto'],
    ] as const)('"%s", first contract %s, changed in %s: one choice, without old names or addresses', (wording, first, changedIn, last) => {
      const samples = [...new Set<Sample>([first, changedIn, 'palmetto', last])];
      const all = samples.map((sample) => upload(sample, sample === changedIn ? editPart(FILES[sample], BODY, ADDRESS, `, ${wording}</w:t>`) : undefined));
      const { clauses } = reviewSetup(all, answersFor(first, NOT_IN_SAMPLES));

      expect(clauses.map(({ index }) => index)).toEqual([2]);
      expect(clauses[0]!.texts).toHaveLength(2);
      expect(clauses[0]!.texts.filter(({ text }) => OLD.test(text))).toEqual([]);
      expect(clauses[0]!.texts.filter(({ text }) => text.includes(`${wording}[Subcontractor Address]`))).toHaveLength(1);
    });

    test('the picked text is saved without any old value', async () => {
      const all = [upload('palmetto'), upload('summit', editPart(FILES.summit, BODY, ADDRESS, ', whose address is </w:t>')), upload('gulfstream')];
      const { file, template } = await createTemplate(all, { ...answers, clauseChoices: [{ part: BODY, index: 2, contract: 1 }] }, 'Subcontract');

      expect(textAt(file, BODY, 2)).toContain('and [Subcontractor Name], whose address is [Subcontractor Address] (“Subcontractor”).');
      expect(packageTexts(file).filter(({ text }) => OLD.test(text))).toEqual([]);
      expect(template.places).toHaveLength(30);
    }, 40_000);
  });

  test.each([
    ['another wording', PLAIN.from, PLAIN.to, 23, false],
    ['another number', 'by the 25th day', 'by the 20th day', 26, true],
    ['another date', PLAIN.from, 'Time is of the essence from May on.', 23, true],
  ])('%s is marked as a possible value or not', (_case, from, to, index, looksLikeValue) => {
    const { clauses } = reviewSetup([upload('palmetto'), upload('summit', editPart(FILES.summit, BODY, from, to))], answers);

    expect(clauses.map((clause) => [clause.index, clause.looksLikeValue])).toEqual([[index, looksLikeValue]]);
  });

  test('while a required field is answered as "Not in my contracts", every clause is marked as a possible value', () => {
    const { clauses } = reviewSetup(
      [upload('palmetto'), upload('summit', editPart(FILES.summit, BODY, PLAIN.from, PLAIN.to))],
      answersFor('palmetto', { ...NOT_IN_SAMPLES, selling_company_default_signer_name: null }),
    );

    expect(clauses.map(({ index, looksLikeValue }) => [index, looksLikeValue])).toEqual([[23, true], [33, true], [44, true]]);
  });

  describe('a different signing deadline in each contract', () => {
    const withDeadline = (sample: Sample, date: string) =>
      upload(sample, editPart(FILES[sample], BODY, '4.2 Contractor', `4.2 Sign this Subcontract by ${date}. Contractor`));
    const both = [withDeadline('palmetto', 'May 1, 2026'), withDeadline('summit', 'February 20, 2026')];

    test('without an answer it is not offered as a clause, and saving is blocked', async () => {
      const review = reviewSetup(both, answersFor('palmetto'));

      expect(review.clauses).toEqual([]);
      expect(field(review, 'scope_due_date')).toMatchObject({ status: 'not_found', optional: false });
      expect(await refusalToSave(both, answersFor('palmetto')))
        .toMatchObject({ code: 'FIELDS_MISSING', details: { fields: Object.keys(NOT_IN_SAMPLES) } });
    });

    test('with its value it is a field', () => {
      const review = reviewSetup(both, answersFor('palmetto', { ...NOT_IN_SAMPLES, scope_due_date: 'May 1, 2026' }));

      expect(review.clauses).toEqual([]);
      expect(field(review, 'scope_due_date')).toMatchObject({ status: 'found' });
    });

    test('answered as "Not in my contracts", it looks like a value', () => {
      expect(reviewSetup(both, answers).clauses.map(({ index, looksLikeValue }) => [index, looksLikeValue])).toEqual([[27, true]]);
    });
  });
});

describe('files that cannot be used', () => {
  const inBody = (sample: Sample, from: string, to: string) => upload(sample, editPart(FILES[sample], BODY, from, to));
  const bodyOf = (sample: Sample) => strFromU8(unzipSync(FILES[sample])[BODY]!);
  const paragraph = (sample: Sample, text: string) => bodyOf(sample).match(PARAGRAPH)!.find((xml) => xml.includes(text))!;

  const [first, second] = [paragraph('summit', '4.2 Contractor'), paragraph('summit', '5.1 Before starting')];
  const swapped = upload('summit', editPart(
    editPart(editPart(FILES.summit, BODY, first, '<!--1-->'), BODY, second, first), BODY, '<!--1-->', second));
  const WRONG_WORDS = ['One Million Two Hundred Eighty-Four', 'One Million Two Hundred Eighty-Five'] as const;
  const ADDED = (tag: string) => `<${tag}><w:r><w:t>added</w:t></w:r></${tag.split(' ')[0]}></w:p>`;

  const CASES: [string, ContractErrorCode, UploadedFile][] = [
    ['amount words that say another number', 'AMOUNT_MISMATCH', inBody('summit', ...WRONG_WORDS)],
    ['retainage words that say another number', 'RETAINAGE_MISMATCH', inBody('summit', 'ten percent (10%)', 'five percent (10%)')],
    ['a paragraph less', 'DIFFERENT_LAYOUT', inBody('summit', paragraph('summit', '4.2 Contractor'), '')],
    ['a paragraph more', 'DIFFERENT_LAYOUT', inBody('summit', paragraph('summit', '4.2 Contractor'), paragraph('summit', '4.2 Contractor').repeat(2))],
    ['a paragraph more at the end', 'DIFFERENT_LAYOUT', upload('summit', editPart(FILES.summit, FOOTER, '</w:ftr>', '<w:p><w:r><w:t>Added line.</w:t></w:r></w:p></w:ftr>'))],
    ['two swapped paragraphs', 'DIFFERENT_LAYOUT', swapped],
    ['an insertion in the body', 'HAS_TRACKED_CHANGES', inBody('summit', '</w:p>', ADDED('w:ins w:id="1"'))],
    ['a deletion in the footer', 'HAS_TRACKED_CHANGES', upload('summit', editPart(FILES.summit, FOOTER, '</w:p>', '<w:del w:id="1"><w:r><w:delText>x</w:delText></w:r></w:del></w:p>'))],
    ['a content control', 'HAS_CONTENT_CONTROLS', inBody('summit', '</w:p>', '<w:sdt><w:sdtContent><w:r><w:t>x</w:t></w:r></w:sdtContent></w:sdt></w:p>')],
    ['a file that is not a zip', 'NOT_A_WORD_FILE', upload('summit', strToU8('This is only text.'))],
    ['a zip without a document', 'NOT_A_WORD_FILE', upload('summit', zipSync({ 'a.txt': strToU8('a') }))],
  ];

  test.each(CASES)('%s: %s, with the name of the file', async (_case, code, file) => {
    const error = await refusal(() => reviewSetup([upload('palmetto'), file], answersFor('palmetto')));

    expect(error).toMatchObject({ code, details: { file: 'summit.docx' } });
    expect(error.message).toContain('summit.docx');
  });

  test('two articles that were swapped and renumbered: DIFFERENT_LAYOUT', async () => {
    const texts = ['ARTICLE 5. ', '5.1 Before starting', 'ARTICLE 6. ', '6.1 To the fullest'];
    const [heading5, clause5, heading6, clause6] = texts.map((text) => paragraph('summit', text)) as [string, string, string, string];
    const renumbered = (xml: string, from: number, to: number) => xml.replace(`ARTICLE ${from}.`, `ARTICLE ${to}.`).replace(`>${from}.1 `, `>${to}.1 `);
    const file = [
      [heading5, '<!--a-->'], [clause5, '<!--b-->'], [heading6, renumbered(heading5, 5, 6)], [clause6, renumbered(clause5, 5, 6)],
      ['<!--a-->', renumbered(heading6, 6, 5)], ['<!--b-->', renumbered(clause6, 6, 5)],
    ].reduce((content, [from, to]) => editPart(content, BODY, from!, to!), FILES.summit);
    expect(textAt(file, BODY, 29)).toMatch(/^5\.1 To the fullest/);

    expect(await refusal(() => reviewSetup([upload('palmetto'), upload('summit', file)], answersFor('palmetto', NOT_IN_SAMPLES))))
      .toMatchObject({ code: 'DIFFERENT_LAYOUT', details: { file: 'summit.docx' } });
  });

  test.each([
    ['AMOUNT_MISMATCH', ...WRONG_WORDS, {}, 21],
    ['RETAINAGE_MISMATCH', 'ten percent (10%)', 'five percent (10%)', { scope_retainage_percentage: 'five percent (10%)' }, 26],
  ] as const)('%s in the first contract shows the sentence', async (code, from, to, changes, index) => {
    const first = inBody('summit', from, to);

    expect(await refusalToSave([first], answersFor('summit', changes)))
      .toMatchObject({ code, details: { file: 'summit.docx', sentence: textAt(first.content, BODY, index) } });
  });

  test('no file at all is refused', async () => {
    expect(await refusal(() => reviewSetup([], { fields: [] }))).toMatchObject({ code: 'NOT_A_WORD_FILE' });
  });

  test('an extra blank line is accepted', () => {
    const other = inBody('summit', paragraph('summit', '4.2 Contractor'), `<w:p/>${paragraph('summit', '4.2 Contractor')}`);

    expect(reviewSetup([upload('palmetto'), other], answersFor('palmetto')).clauses).toEqual([]);
  });
});

describe('other contracts Northgate could have', () => {
  test('a company name already in capitals still gives the uppercase place', async () => {
    const name = 'Gulfstream Mechanical Services, Inc.';
    const inFooter = editPart(FILES.gulfstream, FOOTER, name, 'GMS, INC.');
    const inCapitals = editPart(editPart(inFooter, BODY, name, 'GMS, INC.'), BODY, name.toUpperCase(), 'GMS, INC.');
    vi.mocked(fillContract).mockImplementationOnce(async () => saved.palmetto.file);
    const files = [upload('gulfstream', inCapitals), upload('palmetto')];
    const { template } = await createTemplate(files, answersFor('gulfstream', { selling_company_name: 'GMS, INC.' }), 'Subcontract');

    expect(template.places).toEqual(saved.palmetto.template.places);
  });

  test('a date copied as 6/1/2026 is refused, with the sentence', async () => {
    const first = upload('palmetto', editPart(FILES.palmetto, BODY, 'June 1, 2026', '6/1/2026'));

    expect(await refusalToSave([first], answersFor('palmetto', { project_estimated_start_date: '6/1/2026' }))).toMatchObject({
      code: 'VALUE_UNCLEAR',
      details: { file: 'palmetto.docx', fields: ['project_estimated_start_date'], sentence: textAt(first.content, BODY, 23) },
    });
  });
});

describe('a value of another contract that is not clear', () => {
  const answers = answersFor('palmetto', NOT_IN_SAMPLES);
  const NAME = VALUES.summit.selling_company_name;

  /**
   * Setup stops for this file, with and without a third contract, and never offers a choice. One
   * sentence is shown, or two when the places of a field disagree.
   */
  async function expectUnclear(first: Sample, other: UploadedFile, code: Code, sentences: RegExp[], message = /./) {
    const third = SAMPLES.filter((sample) => sample !== first && other.name !== `${sample}.docx`);
    const paragraphs = readContract(other.content).paragraphs.map(({ text }) => text);
    const ready = answersFor(first, NOT_IN_SAMPLES);
    for (const files of [[upload(first), other], [upload(first), other, ...uploads(...third)]]) {
      for (const work of [() => reviewSetup(files, ready), () => createTemplate(files, ready, 'Subcontract')]) {
        const error = await refusal(work);
        expect(error).toMatchObject({ code: 'VALUE_UNCLEAR', details: { file: other.name, fields: [code] } });
        expect(error.message).toMatch(message);

        const shown = error.details.sentence!.split(' / ');
        expect(shown).toEqual(sentences.map((sentence) => expect.stringMatching(sentence)));
        expect(paragraphs).toEqual(expect.arrayContaining(shown));
        expect(new Set(shown).size).toBe(sentences.length);
      }
    }
  }

  test('a signature date that is not the effective date', () =>
    expectUnclear('palmetto', upload('summit', editPart(FILES.summit, BODY, '03/02/2026', '03/05/2026')),
      'scope_effective_date', [/^This Subcontract .* as of March 2, 2026 /, /^Date: 03\/05\/2026$/], /not the same everywhere/));

  test('a start date written as 4/6/2026', () =>
    expectUnclear('palmetto', upload('summit', editPart(FILES.summit, BODY, 'April 6, 2026', '4/6/2026')),
      'project_estimated_start_date', [/^3\.1 .* on 4\/6\/2026 and/], /written as "4\/6\/2026"/));

  test('the short company name only in the footer', () =>
    expectUnclear('palmetto', upload('summit', editPart(FILES.summit, FOOTER, NAME, 'Summit Ridge Electric')),
      'selling_company_name', [/^This Subcontract .* Summit Ridge Electric, LLC, /, /^Summit Ridge Electric\t/]));

  test.each([
    [10, 'the table', /^Riverside Health Partners$/, /^1\.1 .* Riverside Health Partners, LLC \(/],
    [17, 'paragraph 1.1', /^Riverside Health Partners, LLC$/, /^1\.1 .* Riverside Health Partners \(/],
  ])('a project owner without ", LLC" only in paragraph %i, %s', (index, _where, ...sentences) =>
    expectUnclear('palmetto', upload('summit', editParagraph(FILES.summit, index, 'Riverside Health Partners, LLC', 'Riverside Health Partners')),
      'project_owner_name', sentences));

  test('an address with more text after it in one place', () =>
    expectUnclear('palmetto', upload('summit', editParagraph(FILES.summit, 2, 'FL 33511', 'FL 33511, USA')),
      'selling_company_issuing_office_address', [/^This Subcontract .* FL 33511, USA \(/, /^7\.1 .* FL 33511\.$/], /could not read the Subcontractor Address/));

  test.each([
    'less retainage of five percent of each approved application. Overdue amounts bear interest at ten percent (10%) per year.',
    'less retainage of 5 percent, with interest of ten percent (10%).',
    'less retainage of 5 %, with interest of ten percent (10%).',
    'less retainage of 5%, with interest of ten percent (10%).',
  ])('two percentages in 4.1, where the one in our format is not the retainage: %s', (text) =>
    expectUnclear('summit', upload('palmetto', rewriteParagraph(FILES.palmetto, 26, `4.1 Progress payments shall be made ${text}`)),
      'scope_retainage_percentage', [/^4\.1 /]));

  // If the dates are read in the order of the first contract, start and completion change places.
  test.each([
    ['in 3.1, only the dates', '3.1 Subcontractor shall commence the Work on December 18, 2026 and shall achieve Substantial Completion of the Work no later than April 6, 2026. Time is of the essence.'],
    ['in 3.1, the whole sentence', '3.1 Subcontractor shall achieve Substantial Completion of the Work no later than December 18, 2026 and shall commence the Work on April 6, 2026. Time is of the essence.'],
  ])('the completion date before the start date %s', async (_case, text) => {
    const files = [upload('palmetto'), upload('summit', rewriteParagraph(FILES.summit, 23, text))];

    for (const all of [files, [...files, upload('gulfstream')]]) {
      expect(await refusal(() => reviewSetup(all, answers))).toMatchObject({ code: 'VALUE_UNCLEAR', details: { file: 'summit.docx', sentence: text } });
    }
  });

  test('the completion date before the start date in 3.1 and 3.2', async () => {
    const start = (date: string) => `Subcontractor shall commence the Work on ${date}.`;
    const completion = (date: string) => `Subcontractor shall complete the Work by ${date}.`;
    const inTwo = (sample: Sample, first: string, second: string) =>
      upload(sample, rewriteParagraph(rewriteParagraph(FILES[sample], 23, `3.1 ${first}`), 24, `3.2 ${second}`));
    const files = [
      inTwo('palmetto', start('June 1, 2026'), completion('October 30, 2026')),
      inTwo('summit', completion('December 18, 2026'), start('April 6, 2026')),
    ];

    expect(await refusal(() => reviewSetup(files, answers)))
      .toMatchObject({ code: 'VALUE_UNCLEAR', details: { file: 'summit.docx', sentence: expect.stringMatching(/^3\.[12] /) } });
  });

  test('a detail that only one contract has in a sentence is not offered as a choice', async () => {
    const other = upload('summit', editPart(FILES.summit, BODY, ' of each approved application.', ' of each approved application for Electrical Work.'));

    expect(await refusal(() => reviewSetup([upload('palmetto'), other], answers))).toMatchObject({
      code: 'VALUE_UNCLEAR',
      details: { file: 'palmetto.docx', fields: ['scope_name'], sentence: textAt(FILES.palmetto, BODY, 26) },
    });
  });

  describe('the first contract has a company named exactly like its signer', () => {
    const signer = VALUES.palmetto.selling_company_default_signer_name;
    const name = VALUES.palmetto.selling_company_name.replace('&', '&amp;');
    const inBody = editPart(editPart(FILES.palmetto, BODY, name, signer), BODY, 'PALMETTO DRYWALL &amp; FRAMING CO.', signer.toUpperCase());
    const files = [upload('palmetto', editPart(inBody, FOOTER, name, signer)), upload('summit')];
    const sameName = answersFor('palmetto', { ...NOT_IN_SAMPLES, selling_company_name: signer });
    const { sharedPlaces } = reviewSetup(files, sameName);
    const IN_NOTICES = sharedPlaces.filter(({ index }) => index === 33);
    const choose = (inNotices: Code[]) => ({
      ...sameName,
      placeChoices: sharedPlaces.map((place) => {
        const isSigner = place.index === 44;
        const code = place.index === 33 ? inNotices[IN_NOTICES.indexOf(place)]! : isSigner ? 'selling_company_default_signer_name' : 'selling_company_name';
        return { part: place.part, index: place.index, start: place.start, code };
      }),
    });

    test('with the right choices nothing differs', () => {
      expect(IN_NOTICES).toHaveLength(2);
      expect(reviewSetup(files, choose(['selling_company_default_signer_name', 'selling_company_name']))).toMatchObject({ clauses: [] });
    });

    test('with the two places in 7.1 swapped, setup stops and offers no choice', async () => {
      expect(await refusal(() => reviewSetup(files, choose(['selling_company_name', 'selling_company_default_signer_name']))))
        .toMatchObject({ code: 'VALUE_UNCLEAR' });
    });
  });

  test('a company named after its signer is read correctly', async () => {
    const name = 'Maria L. Santos, LLC';
    const inBody = editPart(editPart(FILES.summit, BODY, NAME, name), BODY, NAME.toUpperCase(), name.toUpperCase());
    const files = [upload('palmetto'), upload('summit', editPart(inBody, FOOTER, NAME, name)), upload('gulfstream')];

    expect(reviewSetup(files, answers).clauses).toEqual([]);
    vi.mocked(fillContract).mockImplementationOnce(async () => saved.palmetto.file);
    expect((await createTemplate(files, answers, 'Subcontract')).template.places).toEqual(saved.palmetto.template.places);
  });
});

test('no contract copy is left in the temporary folder when the proof fails after a real fill', async () => {
  const { fillContract: realFill } = await vi.importActual<typeof import('./filler.ts')>('./filler.ts');
  vi.mocked(fillContract).mockImplementationOnce(async (...fill) => editPart(await realFill(...fill), BODY, 'Time is of', 'Time was of'));

  expect(await refusalToSave(uploads('palmetto'), answersFor('palmetto'))).toMatchObject({ code: 'WORDING_CHANGED' });
  expect(readdirSync(temporary)).toEqual([]);
}, 30_000);
