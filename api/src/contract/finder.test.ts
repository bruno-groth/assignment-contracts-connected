import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { findMismatch, findPlaces, type Form } from './finder.ts';
import { readContract, type Contract } from './reader.ts';

const BODY = 'word/document.xml';
const HEADER = 'word/header1.xml';
const FOOTER = 'word/footer1.xml';

const readSample = (name: string) =>
  readContract(
    new Uint8Array(
      readFileSync(new URL(`../../../.claude/context/challenge/docs/subcontract-${name}.docx`, import.meta.url)),
    ),
  );

const palmetto = readSample('palmetto-drywall');
const summit = readSample('summit-ridge-electric');
const gulfstream = readSample('gulfstream-mechanical');

/** Copies a contract with one text changed. Fails if the text to change is not there. */
function withText(contract: Contract, from: string, to: string): Contract {
  expect(contract.paragraphs.some((p) => p.text.includes(from)), `fixture: no ${from}`).toBe(true);
  return {
    ...contract,
    paragraphs: contract.paragraphs.map((p) => ({ ...p, text: p.text.replaceAll(from, () => to) })),
  };
}

type Expected = [part: string, index: number, form: Form];

// The paragraphs where each value appears. The three samples share one layout.
const PLACES = {
  selling_company_name: [[BODY, 2, 'exact'], [BODY, 33, 'exact'], [BODY, 40, 'uppercase'], [FOOTER, 0, 'exact']],
  selling_company_issuing_office_address: [[BODY, 2, 'exact'], [BODY, 33, 'exact']],
  selling_company_license_number: [[BODY, 14, 'exact']],
  selling_company_default_signer_name: [[BODY, 33, 'exact'], [BODY, 44, 'exact']],
  selling_company_default_signer_title: [[BODY, 47, 'exact']],
  project_name: [[BODY, 4, 'exact'], [BODY, 17, 'exact'], [HEADER, 1, 'exact']],
  project_number: [[BODY, 6, 'exact']],
  project_location_address: [[BODY, 8, 'exact'], [BODY, 17, 'exact']],
  project_owner_name: [[BODY, 10, 'exact'], [BODY, 17, 'exact']],
  project_estimated_start_date: [[BODY, 23, 'exact']],
  project_estimated_end_date: [[BODY, 23, 'exact']],
  scope_name: [[BODY, 1, 'exact']],
  scope_description: [[BODY, 18, 'exact']],
  scope_contract_number: [[BODY, 12, 'exact'], [HEADER, 0, 'exact']],
  scope_amount: [[BODY, 21, 'exact'], [BODY, 21, 'words']],
  scope_retainage_percentage: [[BODY, 26, 'exact']],
  scope_effective_date: [[BODY, 2, 'exact'], [BODY, 46, 'shortDate'], [BODY, 48, 'shortDate']],
} satisfies Record<string, Expected[]>;

type Code = keyof typeof PLACES;
const CODES = Object.keys(PLACES) as Code[];

interface Sample {
  contract: Contract;
  values: Record<Code, string>;
  /** Texts that differ from the source value, by form. */
  forms: { uppercase: string; shortDate: string; words: string };
}

const RIVERSIDE = {
  project_name: 'Riverside Medical Office Building',
  project_number: 'NB-2026-031',
  project_location_address: '2200 W. Kennedy Blvd, Tampa, FL 33609',
  project_owner_name: 'Riverside Health Partners, LLC',
  scope_retainage_percentage: 'ten percent (10%)',
};

const SAMPLES: Record<string, Sample> = {
  Palmetto: {
    contract: palmetto,
    values: {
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
    forms: {
      uppercase: 'PALMETTO DRYWALL & FRAMING CO.',
      shortDate: '05/11/2026',
      words: 'Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars',
    },
  },
  'Summit Ridge': {
    contract: summit,
    values: {
      ...RIVERSIDE,
      selling_company_name: 'Summit Ridge Electric, LLC',
      selling_company_issuing_office_address: '410 Industrial Parkway, Unit B, Brandon, FL 33511',
      selling_company_license_number: 'EC13008421',
      selling_company_default_signer_name: 'Maria L. Santos',
      selling_company_default_signer_title: 'President', // also inside Northgate's "Vice President of Operations"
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
    forms: {
      uppercase: 'SUMMIT RIDGE ELECTRIC, LLC',
      shortDate: '03/02/2026',
      words: 'One Million Two Hundred Eighty-Four Thousand Five Hundred and 00/100 Dollars',
    },
  },
  Gulfstream: {
    contract: gulfstream,
    values: {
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
    forms: {
      uppercase: 'GULFSTREAM MECHANICAL SERVICES, INC.',
      shortDate: '03/09/2026',
      words: 'Nine Hundred Fifty-Six Thousand Two Hundred and 00/100 Dollars',
    },
  },
};

/** Place as one comparable line. Order is not part of the contract, so callers sort. */
const line = (part: string, index: number, form: string, text: string) => `${part}[${index}] ${form}: ${text}`;

const found = (contract: Contract, code: string, sourceText: string) =>
  findPlaces(contract, code, sourceText)
    .map((p) => line(p.part, p.index, p.form, p.text))
    .sort();

/** Like found, without the form. */
const foundTexts = (contract: Contract, code: string, sourceText: string) =>
  findPlaces(contract, code, sourceText).map((p) => `${p.part}[${p.index}] ${p.text}`).sort();

/** Adds text to clause 4.2, which is body paragraph 27. */
const withClause = (contract: Contract, text: string) =>
  withText(contract, '4.2 Contractor', `4.2 ${text} Contractor`);

describe.each(Object.entries(SAMPLES))('findPlaces: %s', (_name, { contract, values, forms }) => {
  test.each(CODES)('%s: finds every place, and only those', (code) => {
    const expected = PLACES[code].map(([part, index, form]) =>
      line(part, index, form, form === 'exact' ? values[code] : forms[form as keyof typeof forms]),
    );

    expect(found(contract, code, values[code])).toEqual(expected.sort());
  });

  test('finds 30 places in total, and start and end mark the text in its paragraph', () => {
    const places = CODES.flatMap((code) => findPlaces(contract, code, values[code]));

    expect(places).toHaveLength(30);
    for (const place of places) {
      const paragraph = contract.paragraphs.find((p) => p.part === place.part && p.index === place.index);
      expect(paragraph?.text.slice(place.start, place.end)).toBe(place.text);
    }
  });
});

describe('findPlaces: matching rules', () => {
  test('signer title "Owner" matches only after "Title:", not the defined term', () => {
    const contract = withText(palmetto, 'Title: Managing Member', 'Title: Owner');

    expect(found(contract, 'selling_company_default_signer_title', 'Owner')).toEqual([line(BODY, 47, 'exact', 'Owner')]);
  });

  test.each(['05/11/2026', '5/11/2026', '2026-05-11'])('effective date given as %s finds both written forms', (sourceText) => {
    expect(foundTexts(palmetto, 'scope_effective_date', sourceText)).toEqual(
      foundTexts(palmetto, 'scope_effective_date', 'May 11, 2026'),
    );
  });

  test.each([
    ['scope_effective_date', 'March 9, 2026', '03/09/2026', '3/9/2026'],
    ['project_estimated_start_date', 'April 20, 2026', '04/20/2026', '4/20/2026'],
    ['project_estimated_end_date', 'January 15, 2027', '01/15/2027', '1/15/2027'],
  ])('%s finds its long, short and copied forms', (code, long, short, copied) => {
    const inSample = foundTexts(gulfstream, code, long);
    expect(inSample).not.toEqual([]);

    for (const sourceText of [long, short, copied]) {
      expect(foundTexts(withClause(gulfstream, `Due ${short}.`), code, sourceText), `source ${sourceText}`).toEqual(
        [...inSample, `${BODY}[27] ${short}`].sort(),
      );
    }
    expect(foundTexts(withClause(gulfstream, `Due ${short} or ${copied}.`), code, copied)).toEqual(
      [...inSample, `${BODY}[27] ${short}`, `${BODY}[27] ${copied}`].sort(),
    );
  });

  test('the signing deadline, which no sample has, is found in both forms', () => {
    const contract = withClause(palmetto, 'Sign by May 1, 2026 (05/01/2026).');

    expect(foundTexts(contract, 'scope_due_date', 'May 1, 2026')).toEqual(
      [`${BODY}[27] May 1, 2026`, `${BODY}[27] 05/01/2026`].sort(),
    );
  });

  test.each([
    ['project_name', 'LAKEWOOD ELEMENTARY SCHOOL ADDITION'],
    ['project_owner_name', 'COASTAL COUNTY SCHOOL BOARD'],
    ['selling_company_name', 'PALMETTO DRYWALL & FRAMING CO.'],
    ['selling_company_default_signer_name', 'ANGELA BROOKS-WHITFIELD'],
    ['scope_name', 'METAL FRAMING AND DRYWALL WORK'],
  ] as const)('%s is also found in uppercase', (code, uppercase) => {
    const sourceText = SAMPLES.Palmetto!.values[code];

    expect(found(withClause(palmetto, `See ${uppercase}.`), code, sourceText)).toEqual(
      [...found(palmetto, code, sourceText), line(BODY, 27, 'uppercase', uppercase)].sort(),
    );
  });

  test('a signer title is found in uppercase, but still only after "Title:"', () => {
    const contract = withClause(withText(palmetto, 'Title: Managing Member', 'Title: MANAGING MEMBER'), 'See MANAGING MEMBER.');

    expect(found(contract, 'selling_company_default_signer_title', 'Managing Member')).toEqual([
      line(BODY, 47, 'uppercase', 'MANAGING MEMBER'),
    ]);
  });

  test('a value that is already in capitals is counted once', () => {
    expect(found(withText(gulfstream, 'HVAC Work', 'HVAC'), 'scope_name', 'HVAC')).toEqual([line(BODY, 1, 'exact', 'HVAC')]);
  });

  // Clause 4.2 has no places in the sample, so any place found there comes from the added text.
  const inClause = (contract: Contract, code: string, sourceText: string) =>
    findPlaces(contract, code, sourceText).filter((p) => p.part === BODY && p.index === 27).map((p) => p.text);
  const { project_number: NUMBER, project_owner_name: OWNER, selling_company_issuing_office_address: ADDRESS } =
    SAMPLES.Palmetto!.values;

  test.each([
    ['project_number', NUMBER, `See ${NUMBER}.`],
    ['project_number', NUMBER, `See ${NUMBER}, as amended.`],
    ['project_number', NUMBER, `See (${NUMBER}).`],
    ['scope_amount', '$412,750.00', 'See $412,750.00.'],
    ['scope_amount', '$412,750.00', 'See $412,750.00, as amended.'],
    ['selling_company_issuing_office_address', ADDRESS, `See 4, ${ADDRESS}.`],
  ])('punctuation around a value is not part of it: %s "%s" in "%s"', (code, sourceText, text) => {
    expect(inClause(withClause(palmetto, text), code, sourceText)).toEqual([sourceText]);
  });

  test.each([
    ['a decimal after it', 'project_number', NUMBER, `See ${NUMBER}.1 today.`],
    ['a digit group after it', 'project_number', NUMBER, `See ${NUMBER},500 today.`],
    ['a decimal before it', 'selling_company_issuing_office_address', ADDRESS, `See 4.${ADDRESS}.`],
    ['a digit group before it', 'selling_company_issuing_office_address', ADDRESS, `See 4,${ADDRESS}.`],
    ['an accented letter before it', 'project_owner_name', OWNER, `See \u00c9${OWNER}.`],
    ['a letter with a separate accent before it', 'project_owner_name', OWNER, `See E\u0301${OWNER}.`],
    ['an accented letter after it', 'project_owner_name', OWNER, `See ${OWNER}\u00e9.`],
  ])('a value with %s is part of something longer', (_case, code, sourceText, text) => {
    expect(inClause(withClause(palmetto, text), code, sourceText)).toEqual([]);
  });

  test('an amount is not found at the end of a larger amount in words', () => {
    const words = 'One Million, Two Hundred Thousand and 00/100 Dollars ($1,200,000.00)';
    const contract = withText(palmetto, `${SAMPLES.Palmetto!.forms.words} ($412,750.00)`, words);

    expect(findPlaces(contract, 'scope_amount', '$200,000.00')).toEqual([]);
  });

  test('a capitalised value does not match the same word in lower case', () => {
    const contract = withText(summit, 'Electrical Work', 'Electrical');

    expect(found(contract, 'scope_name', 'Electrical')).toEqual([line(BODY, 1, 'exact', 'Electrical')]);
  });

  test.each([
    ['retainage without its words', palmetto, 'scope_retainage_percentage', '5%'],
    ['retainage without its figures', palmetto, 'scope_retainage_percentage', 'five percent'],
    ['10% without its words', summit, 'scope_retainage_percentage', '10%'],
    ['an amount without its cents', palmetto, 'scope_amount', '$412,750'],
    ['an amount without its dollar sign', palmetto, 'scope_amount', '412,750.00'],
    ['the end of a larger amount', summit, 'scope_amount', '284,500.00'],
    ['the start of a subcontract number', palmetto, 'scope_contract_number', 'NB-2026-047-SC'],
    ['the end of a subcontract number', palmetto, 'scope_contract_number', '047-SC-005'],
    ['part of a signer title', gulfstream, 'selling_company_default_signer_title', 'Chief Executive'],
    ['a value in another case', palmetto, 'project_owner_name', 'coastal county school board'],
    ['a value that is not in the contract', palmetto, 'selling_company_name', 'Bayside Concrete Co.'],
  ])('finds nothing for %s', (_case, contract, code, sourceText) => {
    expect(findPlaces(contract, code, sourceText)).toEqual([]);
  });
});

describe('findMismatch', () => {
  test.each(Object.entries(SAMPLES))('reports nothing for %s', (_name, { contract, values }) => {
    expect(CODES.filter((code) => findMismatch(contract, code, values[code]) !== null)).toEqual([]);
  });

  test.each([
    ['say another amount', 'Four Hundred Thirteen Thousand Seven Hundred Fifty and 00/100 Dollars'],
    ['are written in another format', 'Four Hundred Twelve Thousand, Seven Hundred Fifty and 00/100 Dollars'],
    ['only end in the right amount', 'One Million Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars'],
  ])('reports an amount whose words %s', (_case, words) => {
    const contract = withText(palmetto, SAMPLES.Palmetto!.forms.words, words);

    expect(findMismatch(contract, 'scope_amount', '$412,750.00')).toBe('AMOUNT_MISMATCH');
  });

  const withAmount = (text: string) => withText(palmetto, `${SAMPLES.Palmetto!.forms.words} ($412,750.00)`, text);
  const WRONG = 'Four Hundred Thirteen Thousand Seven Hundred Fifty';

  test.each([
    `$412,750.00 (${WRONG} and 00/100 Dollars)`,
    `$412,750.00 (${WRONG})`,
    `$412,750.00, ${WRONG} and 00/100 Dollars`,
    `${WRONG} and 00/100 Dollars (USD $412,750.00)`,
    `${WRONG} and 00/100 Dollars - $412,750.00`,
    `${WRONG} and 00/100 Dollars: $412,750.00`,
    `${WRONG} Dollars and No Cents ($412,750.00)`,
    `${WRONG} ($412,750.00)`,
  ])('reports words that say another amount: %s', (text) => {
    expect(findMismatch(withAmount(text), 'scope_amount', '$412,750.00')).toBe('AMOUNT_MISMATCH');
  });

  test.each(['One Thousand, Five Hundred', 'One Thousand and Five Hundred'])('reports "%s" for $500.00', (words) => {
    const contract = withAmount(`${words} and 00/100 Dollars ($500.00)`);

    expect(findMismatch(contract, 'scope_amount', '$500.00')).toBe('AMOUNT_MISMATCH');
  });

  test('reports a misspelled number word', () => {
    const contract = withAmount('Four Hundred Twelve Thousand Seven Hundred Fivty and 00/100 Dollars ($412,750.00)');

    expect(findMismatch(contract, 'scope_amount', '$412,750.00')).toBe('AMOUNT_MISMATCH');
  });

  test('reports wrong words in another paragraph than the figures', () => {
    const contract = withClause(withAmount('$412,750.00'), `${WRONG} and 00/100 Dollars.`);

    expect(findMismatch(contract, 'scope_amount', '$412,750.00')).toBe('AMOUNT_MISMATCH');
  });

  // The right figures are in another paragraph, so the source value is found there.
  test.each([
    ['reports wrong figures', '$412,570.00', 'AMOUNT_MISMATCH'],
    ['accepts the same figures without cents', '$412,750', null],
  ])('%s beside the right words', (_case, figures, expected) => {
    const contract = withClause(
      withAmount(`${SAMPLES.Palmetto!.forms.words} (${figures})`),
      'Contract Sum: $412,750.00.',
    );

    expect(findMismatch(contract, 'scope_amount', '$412,750.00')).toBe(expected);
  });

  const RIGHT = `${SAMPLES.Palmetto!.forms.words} ($412,750.00)`;
  const ALLOWANCE = 'Ten Thousand and 00/100 Dollars ($10,000.00)';

  test.each([
    ['figures after the word "dollars"', 'an amount in U.S. dollars ($412,750.00)'],
    ['another correct amount after it', `${RIGHT}, including an allowance of ${ALLOWANCE}`],
    ['another correct amount before it', `an allowance of ${ALLOWANCE} and ${RIGHT}`],
  ])('reports nothing for %s', (_case, text) => {
    expect(findMismatch(withAmount(text), 'scope_amount', '$412,750.00')).toBeNull();
  });

  test.each(['five percent (10%)', 'ten percent (5%)'])('reports retainage "%s"', (retainage) => {
    const contract = withText(palmetto, 'five percent (5%)', retainage);

    expect(findMismatch(contract, 'scope_retainage_percentage', retainage)).toBe('RETAINAGE_MISMATCH');
  });

  test.each(['five percent (10%)', 'ten percent (5%)'])('reports "%s" in another clause', (percentage) => {
    const contract = withClause(palmetto, `The rate is ${percentage}.`);

    expect(findMismatch(contract, 'scope_retainage_percentage', 'five percent (5%)')).toBe('RETAINAGE_MISMATCH');
  });

  test.each([
    ['twenty-five percent (25%)', 'ten percent (10%)', gulfstream],
    ['one hundred percent (100%)', 'ten percent (10%)', gulfstream],
    ['one hundred ten percent (110%)', 'ten percent (10%)', gulfstream],
    ['one hundred and ten percent (110%)', 'ten percent (10%)', gulfstream],
    ['one hundred five percent (105%)', 'five percent (5%)', palmetto],
    ['one and one-half percent (1.5%)', 'five percent (5%)', palmetto],
  ])('reports nothing for a clause with "%s" when retainage is %s', (percentage, retainage, contract) => {
    expect(findMismatch(withClause(contract, `The rate is ${percentage}.`), 'scope_retainage_percentage', retainage)).toBeNull();
  });
});
