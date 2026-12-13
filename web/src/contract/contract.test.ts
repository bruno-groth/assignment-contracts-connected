import { describe, expect, test } from 'vitest';
import {
  checkedValues, compareRetainage, emptyForm, hintFor, NUMBER, pickProject, projectFieldsToType, RETAINAGE, retainageOptions, typedSections,
  valuesToSend, wordingMessage, type ContractResult, type Project, type RetainageSeen, type TemplateField,
} from './contract';

const lakewood: Project = {
  name: 'Lakewood Elementary School Addition', number: 'NB-2026-047', address: '8800 Lakewood Ranch Road', owner: 'Coastal County School Board',
  highestSubcontractNumber: 'NB-2026-047-SC-005', suggestedNumber: 'NB-2026-047-SC-006',
};
const riverside: Project = {
  name: 'Riverside Medical Office Building', number: 'NB-2026-031', address: '2200 W. Kennedy Blvd', owner: 'Riverside Health Partners, LLC',
  highestSubcontractNumber: 'NB-2026-031-SC-022', suggestedNumber: 'NB-2026-031-SC-023',
};
const projects = [lakewood, riverside];

const field = (code: string, type = 'text'): TemplateField => ({ code, label: `Label of ${code}`, type });
const PROJECT_CODES = ['project_name', 'project_number', 'project_location_address', 'project_owner_name'];
const fields = [
  field('selling_company_name'), ...PROJECT_CODES.map((code) => field(code)), field('project_estimated_start_date', 'date'),
  field(NUMBER), field('scope_amount', 'currency'), field(RETAINAGE, 'percentage'), field('scope_new_detail'),
];
const codes = (items: { code: string }[]) => items.map(({ code }) => code);

describe('what is sent', () => {
  test('a new form has nothing picked, and every value is null', () => {
    const form = emptyForm(projects);

    expect(form).toEqual({ project: null, retainage: null, typed: {} });
    expect(new Set(Object.values(valuesToSend(fields, form, projects)))).toEqual(new Set([null]));
    expect(Object.keys(valuesToSend(fields, form, projects))).toEqual(codes(fields));
  });

  test('a known project fills its four details, and typed values are trimmed', () => {
    const form = { project: 0, retainage: 'five percent (5%)', typed: { selling_company_name: ' Bayside Concrete Co. ', scope_amount: '  ' } };

    expect(valuesToSend(fields, form, projects)).toMatchObject({
      project_name: lakewood.name, project_number: lakewood.number, project_location_address: lakewood.address, project_owner_name: lakewood.owner,
      selling_company_name: 'Bayside Concrete Co.', scope_amount: null, [RETAINAGE]: 'five percent (5%)',
    });
  });

  test('a rate typed under "Other" does not count after she picks a known rate', () => {
    const typed = { [RETAINAGE]: '7%' };

    expect(valuesToSend(fields, { project: null, retainage: 'other', typed }, projects)[RETAINAGE]).toBe('7%');
    expect(valuesToSend(fields, { project: null, retainage: 'ten percent (10%)', typed }, projects)[RETAINAGE]).toBe('ten percent (10%)');
    expect(valuesToSend(fields, { project: null, retainage: null, typed }, projects)[RETAINAGE]).toBeNull();
  });

  test('details typed for another project are not sent with a known one', () => {
    const typed = { project_name: 'Harbor Clinic', project_owner_name: 'Harbor Health' };

    expect(valuesToSend(fields, { project: 'other', retainage: null, typed }, projects)).toMatchObject({ project_name: 'Harbor Clinic', project_number: null });
    expect(valuesToSend(fields, { project: 1, retainage: null, typed }, projects)).toMatchObject({ project_name: riverside.name, project_owner_name: riverside.owner });
  });
});

describe('picking a project', () => {
  test('the number suggested for the old project is removed, and a number she typed stays', () => {
    const suggested = { project: 0 as const, retainage: null, typed: { [NUMBER]: 'NB-2026-047-SC-006' } };
    pickProject(suggested, 1, projects);
    expect(suggested).toEqual({ project: 1, retainage: null, typed: {} });

    const own = { project: 0 as const, retainage: null, typed: { [NUMBER]: 'NB-2026-047-SC-020' } };
    pickProject(own, 'other', projects);
    expect(own.typed).toEqual({ [NUMBER]: 'NB-2026-047-SC-020' });
  });

  test('only details that are not known have to be typed', () => {
    const known = [{ ...lakewood, owner: null }];
    const toType = (project: number | 'other' | null) => codes(projectFieldsToType(fields, { project, retainage: null, typed: {} }, known));

    expect(toType(null)).toEqual([]);
    expect(toType(0)).toEqual(['project_owner_name']);
    expect(toType('other')).toEqual(PROJECT_CODES);
    expect(emptyForm([]).project).toBe('other');
  });
});

test('every field is asked exactly once: in a group, or in its own place', () => {
  const grouped = typedSections(fields).flatMap((section) => codes(section.fields));

  expect([...grouped, ...PROJECT_CODES, RETAINAGE, NUMBER].sort()).toEqual(codes(fields).sort());
  expect(typedSections(fields).at(-1)).toMatchObject({ title: 'Other details', fields: [{ code: 'scope_new_detail' }] });
  expect(hintFor(field('project_estimated_start_date', 'date'))).toContain('7/13/2026');
});

describe('retainage', () => {
  const FIVE = 'five percent (5%)';
  const TEN = 'ten percent (10%)';
  const seen: RetainageSeen[] = [
    { value: FIVE, project: lakewood.name, contracts: 1 },
    { value: TEN, project: riverside.name, contracts: 2 },
  ];

  test('each rate is offered once, with where it was used', () => {
    expect(retainageOptions([...seen, { value: FIVE, project: riverside.name, contracts: 1 }])).toEqual([
      { value: FIVE, usedIn: `used in 1 contract for ${lakewood.name} and 1 contract for ${riverside.name}` },
      { value: TEN, usedIn: `used in 2 contracts for ${riverside.name}` },
    ]);
  });

  test.each([
    ['the rate of this project', FIVE, lakewood.name, seen, 'same'],
    ['the rate of another project (the 10% instead of 5% mistake)', TEN, lakewood.name, seen, 'different'],
    ['a rate nobody used', 'seven percent (7%)', 'Harbor Clinic', seen, 'different'],
    ['a new project while earlier ones used several rates', FIVE, 'Harbor Clinic', seen, 'unsure'],
    ['a new project while all earlier ones used this rate', TEN, 'Harbor Clinic', seen.slice(1), 'same'],
    ['this project used several rates', FIVE, lakewood.name, [...seen, { value: TEN, project: lakewood.name, contracts: 1 }], 'unsure'],
    ['the project name in another case', FIVE, ' lakewood elementary school addition', seen, 'same'],
    ['no project yet', FIVE, null, seen, 'unsure'],
    ['no earlier contracts', FIVE, lakewood.name, [], 'unsure'],
  ] as const)('%s', (_case, value, project, earlier, result) => {
    expect(compareRetainage(value, project, [...earlier]).result).toBe(result);
  });

  test('the warning names the rate that was used before', () => {
    expect(compareRetainage(TEN, lakewood.name, seen).message).toContain(`${FIVE} in 1 contract for ${lakewood.name}`);
  });
});

describe('check and download', () => {
  const template = { id: 't', name: 'Subcontract', fields };
  const value = (code: string, text: string) => ({ code, label: code, value: text });
  const result: ContractResult = {
    id: 'c', ready: false, wording: { paragraphs: 51 },
    missing: [{ code: 'selling_company_name', label: 'Subcontractor Name' }],
    values: [
      value('project_name', lakewood.name!), value(NUMBER, 'NB-2026-047-SC-006'), value('scope_amount', '$638,000.00'),
      value('scope_amount_in_words', 'Six Hundred Thirty-Eight Thousand and 00/100 Dollars'), value(RETAINAGE, 'five percent (5%)'),
    ],
  };

  test('each value has its source, the words follow the amount, and a missing value says so', () => {
    const form = { project: 0, retainage: 'five percent (5%)', typed: { [NUMBER]: 'NB-2026-047-SC-006', scope_amount: '638000' } };
    const rows = checkedValues(template, result, form, projects);
    const sourceOf = Object.fromEntries(rows.map(({ code, source }) => [code, source]));

    expect(sourceOf).toMatchObject({
      selling_company_name: 'Still missing', project_name: 'From the project you picked', [NUMBER]: 'Suggested number, picked by you',
      scope_amount: 'Typed by you', scope_amount_in_words: 'Calculated from the amount', [RETAINAGE]: 'Picked by you',
    });
    expect(rows.find(({ code }) => code === 'selling_company_name')?.value).toBeNull();
    expect(codes(rows).indexOf('scope_amount_in_words')).toBe(codes(rows).indexOf('scope_amount') + 1);
  });

  test('values typed for another project, or a typed rate, say so', () => {
    const form = { project: 'other' as const, retainage: 'other', typed: { project_name: 'Harbor Clinic', [RETAINAGE]: '5%', [NUMBER]: 'X-1' } };
    const rows = checkedValues(template, result, form, projects);

    for (const code of ['project_name', RETAINAGE, NUMBER]) expect(rows.find((row) => row.code === code)?.source, code).toBe('Typed by you');
  });

  test('the wording message mentions brackets only while something is missing', () => {
    expect(wordingMessage(result)).toMatch(/^51 paragraphs checked\..*\[square brackets\]\.$/);
    expect(wordingMessage({ ...result, ready: true })).not.toContain('brackets');
  });
});
