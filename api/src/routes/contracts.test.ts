import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { beforeAll, describe, expect, test, vi } from 'vitest';
import { ContractError } from '../contract/errors.ts';
import { readContract } from '../contract/reader.ts';
import { Storage } from '../storage/storage.ts';
import { fillContract } from '../template/filler.ts';
import { answersFor, BODY, editPart, FILES, startTestApi, upload, VALUES } from './testing.ts';

// The real filler runs, unless a test replaces one call.
vi.mock('../template/filler.ts', async (load) => {
  const filler = await load<typeof import('../template/filler.ts')>();
  return { ...filler, fillContract: vi.fn(filler.fillContract) };
});

const { app, data, get, post } = startTestApi();

/** As she could type them, in other formats than the contract uses. */
const TYPED: Record<string, string | null> = {
  selling_company_name: ' Bayside Concrete Co. ',
  selling_company_issuing_office_address: '5100 Gandy Blvd, Tampa, FL 33611',
  selling_company_license_number: 'CGC1533310',
  selling_company_default_signer_name: 'Luis Ferreira',
  selling_company_default_signer_title: 'Owner',
  project_name: VALUES.palmetto.project_name,
  project_number: VALUES.palmetto.project_number,
  project_location_address: VALUES.palmetto.project_location_address,
  project_owner_name: VALUES.palmetto.project_owner_name,
  project_estimated_start_date: '7/13/2026',
  project_estimated_end_date: 'november 20, 2026',
  scope_name: 'Concrete Work',
  scope_description: 'Concrete foundations and slab on grade.',
  scope_contract_number: 'NB-2026-047-SC-006',
  scope_amount: '638000',
  scope_retainage_percentage: '5',
  scope_effective_date: '2026-06-22',
};

/** Every text that must change from the Palmetto contract to Bayside's, which is for the same project. */
const CHANGES: [string, string][] = [
  ['Palmetto Drywall & Framing Co.', 'Bayside Concrete Co.'],
  ['PALMETTO DRYWALL & FRAMING CO.', 'BAYSIDE CONCRETE CO.'],
  [VALUES.palmetto.selling_company_issuing_office_address, '5100 Gandy Blvd, Tampa, FL 33611'],
  ['CBC1261544', 'CGC1533310'],
  ['Angela Brooks-Whitfield', 'Luis Ferreira'],
  ['Managing Member', 'Owner'],
  ['June 1, 2026', 'July 13, 2026'],
  ['October 30, 2026', 'November 20, 2026'],
  [VALUES.palmetto.scope_name, 'Concrete Work'],
  [VALUES.palmetto.scope_description, 'Concrete foundations and slab on grade.'],
  ['NB-2026-047-SC-005', 'NB-2026-047-SC-006'],
  ['$412,750.00', '$638,000.00'],
  ['Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars', 'Six Hundred Thirty-Eight Thousand and 00/100 Dollars'],
  ['May 11, 2026', 'June 22, 2026'],
  ['05/11/2026', '06/22/2026'],
];
const OLD_TEXTS = /Palmetto|Summit Ridge|Gulfstream|Riverside|Brooks|Santos|Oyelaran|Managing Member|Drywall|Electric|HVAC|412,750|1,284,500|956,200|SC-0(?:05|14|22)|NB-2026-031|CBC1261544|EC13008421|CMC1250937|05\/11\/2026|03\/0[29]\/2026/i;

const packageText = (file: Uint8Array) => Object.values(unzipSync(file)).map((part) => strFromU8(part).replace(/<[^>]*>/g, '')).join('\n');
const overview = async () => (await get('/api/templates')).json();
const create = (values: Record<string, string | null>) => post('/api/contracts', { templateId, values });
const numberFor = (projects: { number: string; suggestedNumber: string }[], number: string) =>
  projects.find((project) => project.number === number)?.suggestedNumber;

const samples = [upload('palmetto'), upload('summit'), upload('gulfstream')];
async function saveTemplate(name: string) {
  const fields = answersFor('palmetto');
  const { id } = (await post('/api/setups', { files: samples, fields })).json();
  return post('/api/templates', { setupId: id, name, fields, placeChoices: [], clauseChoices: [] });
}

let templateId: string;
let afterSetup: any;
let template: Uint8Array;
beforeAll(async () => {
  const response = await saveTemplate(' Northgate subcontract ');
  expect(response.statusCode).toBe(201);
  expect(response.json()).toEqual({ id: expect.any(String), name: 'Northgate subcontract', wording: { paragraphs: 51 } });
  templateId = response.json().id;
  afterSetup = await overview();
  template = (await get(`/api/templates/${templateId}/document`)).rawPayload;
}, 60_000);

test('after setup: the template, projects, next numbers and rates are offered, and the uploaded contracts are gone', () => {
  expect(afterSetup.templates).toEqual([{ id: templateId, name: 'Northgate subcontract', fields: expect.any(Array) }]);
  expect(afterSetup.templates[0].fields.map(({ code }: { code: string }) => code).sort()).toEqual(Object.keys(TYPED).sort());
  expect(numberFor(afterSetup.projects, 'NB-2026-047')).toBe('NB-2026-047-SC-006');
  expect(numberFor(afterSetup.projects, 'NB-2026-031')).toBe('NB-2026-031-SC-023');
  expect(afterSetup.retainageSeen).toEqual(expect.arrayContaining([
    { value: 'ten percent (10%)', project: 'Riverside Medical Office Building', contracts: 2 },
    { value: 'five percent (5%)', project: 'Lakewood Elementary School Addition', contracts: 1 },
  ]));
  expect(packageText(template)).not.toMatch(OLD_TEXTS);
  expect(readdirSync(join(data, 'setups'))).toEqual([]);
});

describe('the contract for Bayside', () => {
  let created: any;
  let afterCheck: unknown;
  let download: Awaited<ReturnType<typeof get>>;
  beforeAll(async () => {
    const response = await create(TYPED);
    expect(response.statusCode).toBe(201);
    created = response.json();
    await get(`/api/contracts/${created.id}/document`);
    afterCheck = await overview();
    download = await get(`/api/contracts/${created.id}/document?download=1`);
  }, 60_000);

  test('it is ready, with every value as written in the contract', () => {
    expect(created).toMatchObject({ ready: true, missing: [], wording: { paragraphs: 51 } });
    expect(Object.fromEntries(created.values.map(({ code, value }: { code: string; value: string }) => [code, value]))).toEqual({
      ...TYPED,
      selling_company_name: 'Bayside Concrete Co.',
      project_estimated_start_date: 'July 13, 2026',
      project_estimated_end_date: 'November 20, 2026',
      scope_amount: '$638,000.00',
      scope_amount_in_words: 'Six Hundred Thirty-Eight Thousand and 00/100 Dollars',
      scope_retainage_percentage: 'five percent (5%)',
      scope_effective_date: 'June 22, 2026',
    });
  });

  test('the download has its name', () => {
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const header = String(download.headers['content-disposition']);
    expect(header).toContain('filename="Subcontract NB-2026-047-SC-006 - Bayside Concrete Co.docx"');
    expect(decodeURIComponent(/filename\*=UTF-8''(\S+)/.exec(header)![1]!)).toBe('Subcontract NB-2026-047-SC-006 - Bayside Concrete Co.docx');
  });

  test("it is Palmetto's contract with only the values changed, in the body, tables, header, footer and title", () => {
    const change = (text: string) => CHANGES.reduce((changed, [from, to]) => changed.replaceAll(from, () => to), text);
    const source = readContract(FILES.palmetto);

    expect(readContract(download.rawPayload)).toEqual({
      title: 'Subcontract NB-2026-047-SC-006',
      paragraphs: source.paragraphs.map((paragraph) => ({ ...paragraph, text: change(paragraph.text) })),
    });
  });

  test('no old value and no label is left anywhere in the file', () => {
    expect(packageText(download.rawPayload)).not.toMatch(OLD_TEXTS);
    const { title, paragraphs } = readContract(download.rawPayload);
    expect([title, ...paragraphs.map(({ text }) => text)].filter((text) => /[[\]]/.test(text))).toEqual([]);
  });

  test('checking and previewing it changes nothing about the company', () => {
    expect(afterCheck).toEqual(afterSetup);
  });

  test('once downloaded, its number moves the next one on, and its rate is not counted as a past contract', async () => {
    const { projects, retainageSeen } = await overview();

    expect(projects).toHaveLength(2);
    expect(numberFor(projects, 'NB-2026-047')).toBe('NB-2026-047-SC-007');
    expect(retainageSeen).toEqual(afterSetup.retainageSeen);
  });
});

describe('downloading a contract updates the company', () => {
  /** Saved directly, because only the download matters here. Returns the known projects after it. */
  async function projectsAfterDownload(project: Record<string, string>) {
    const values = Object.entries(project).map(([code, value]) => ({ code, label: code, value }));
    const id = await new Storage(data).saveContract({ file: template, ready: true, missing: [], values, wording: { paragraphs: 51 } });
    const response = await get(`/api/contracts/${id}/document?download=1`);
    if (response.statusCode !== 200) throw new Error(`Download gave ${response.statusCode}.`);
    return (await overview()).projects;
  }

  test('a new project is added with its next number', async () => {
    expect(await projectsAfterDownload({
      project_name: 'Harbor Clinic', project_number: 'NB-2026-060', project_location_address: '1 Harbor Way', project_owner_name: 'Harbor Health',
      scope_contract_number: 'NB-2026-060-SC-001',
    })).toContainEqual({
      name: 'Harbor Clinic', number: 'NB-2026-060', address: '1 Harbor Way', owner: 'Harbor Health',
      highestSubcontractNumber: 'NB-2026-060-SC-001', suggestedNumber: 'NB-2026-060-SC-002',
    });
  });

  test('the newest details of a known project replace the old ones, and a lower number does not replace the highest', async () => {
    expect(await projectsAfterDownload({
      project_name: 'Riverside Medical Center', project_number: 'NB-2026-031', project_location_address: '2300 W. Kennedy Blvd', project_owner_name: 'Riverside Health, Inc.',
      scope_contract_number: 'NB-2026-031-SC-003',
    })).toContainEqual({
      name: 'Riverside Medical Center', number: 'NB-2026-031', address: '2300 W. Kennedy Blvd', owner: 'Riverside Health, Inc.',
      highestSubcontractNumber: 'NB-2026-031-SC-022', suggestedNumber: 'NB-2026-031-SC-023',
    });
  });
});

test('missing values: the preview shows their labels, and the download is refused with NOT_READY', async () => {
  const before = await overview();
  const response = await create({ ...TYPED, scope_contract_number: null, scope_effective_date: '  ', project_name: 'New Harbor Clinic', project_number: 'NB-2026-099' });

  expect(response.statusCode).toBe(201);
  const { id, ready, missing } = response.json();
  expect({ ready, missing }).toEqual({
    ready: false, missing: [{ code: 'scope_contract_number', label: 'Subcontract Number' }, { code: 'scope_effective_date', label: 'Effective Date' }],
  });

  const preview = await get(`/api/contracts/${id}/document`);
  expect(preview.statusCode).toBe(200);
  expect(preview.headers['content-disposition']).toBeUndefined();
  const { title, paragraphs } = readContract(preview.rawPayload);
  expect(title).toBe('Subcontract [Subcontract Number]');
  const labels = new Set(paragraphs.flatMap(({ text }) => text.match(/\[.*?\]/g) ?? []));
  expect([...labels].sort()).toEqual(['[Effective Date]', '[Subcontract Number]']);

  const download = await get(`/api/contracts/${id}/document?download=1`);
  expect(download.statusCode).toBe(409);
  expect(download.json().error).toMatchObject({
    code: 'NOT_READY', message: expect.stringContaining('Subcontract Number, Effective Date'), fields: ['scope_contract_number', 'scope_effective_date'],
  });
  // An unfinished contract says nothing about the company yet.
  expect(await overview()).toEqual(before);
}, 30_000);

describe('values that cannot be used: 422 INVALID_VALUE before anything is filled', () => {
  const START = 'project_estimated_start_date';
  const END = 'project_estimated_end_date';

  test.each([
    ['one message for each wrong field', { scope_amount: '638.000,00', scope_retainage_percentage: '5.5', [START]: '13/7/2026' }, ['scope_amount', 'scope_retainage_percentage', START]],
    ['a start date after the completion date', { [START]: '11/21/2026' }, [START, END]],
    ['a start date equal to the completion date', { [START]: '11/20/2026' }, [START, END]],
    ['a value that looks like an empty label', { selling_company_name: '[Subcontractor Name]' }, ['selling_company_name']],
    ['a hidden character', { selling_company_name: 'Bayside​ Concrete Co.' }, ['selling_company_name']],
  ])('%s', async (_case, changes, codes) => {
    vi.mocked(fillContract).mockClear();
    const response = await create({ ...TYPED, ...changes });

    expect(response.statusCode).toBe(422);
    const { code, fields, fieldMessages } = response.json().error;
    expect(code).toBe('INVALID_VALUE');
    expect([...fields].sort()).toEqual([...codes].sort());
    expect(Object.keys(fieldMessages).sort()).toEqual([...codes].sort());
    expect(fillContract).not.toHaveBeenCalled();
  });
});

describe('a contract that cannot be proven is not saved', () => {
  const savedContracts = () => readdirSync(join(data, 'contracts'));

  test.each([
    ['WORDING_CHANGED', async () => editPart(template, BODY, 'Time is of the essence', 'Time is not of the essence')],
    ['FILL_FAILED', async () => { throw new ContractError('FILL_FAILED', 'Not created.'); }],
  ])('%s: 500', async (code, result) => {
    const before = savedContracts();
    vi.mocked(fillContract).mockImplementationOnce(result);
    // Without values, the right output would be the template itself.
    const response = await create({});

    expect(response.statusCode).toBe(500);
    expect(response.json()).toEqual({ error: { code, message: expect.any(String) } });
    expect(savedContracts()).toEqual(before);
  });

  test('TEMPLATE_CHANGED: 409 for a template that was edited outside the app', async () => {
    const path = join(data, 'templates', templateId, 'template.docx');
    const original = readFileSync(path);
    writeFileSync(path, editPart(original, BODY, 'Time is of the essence', 'Time is not of the essence'));
    const response = await create(TYPED);
    writeFileSync(path, original);

    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe('TEMPLATE_CHANGED');
  });
});

test('a second template from the same contracts is listed first, and does not count their retainage again', async () => {
  const before = await overview();
  vi.mocked(fillContract).mockImplementationOnce(async () => template);
  const { id } = (await saveTemplate('Second')).json();

  const { templates, projects, retainageSeen } = await overview();
  expect(templates.map((item: { id: string }) => item.id)).toEqual([id, templateId]);
  expect(retainageSeen).toEqual(before.retainageSeen);
  expect(projects).toHaveLength(before.projects.length);
});

test('when the company cannot be updated, saving fails without leaving a template, and she can try again', async () => {
  const before = await overview();
  const setups = readdirSync(join(data, 'setups'));
  vi.mocked(fillContract).mockImplementationOnce(async () => template);
  const update = vi.spyOn(Storage.prototype, 'updateCompany').mockRejectedValueOnce(new Error('Disk full'));
  const response = await saveTemplate('Third');
  update.mockRestore();

  expect(response.statusCode).toBe(500);
  expect(await overview()).toEqual(before);
  expect(readdirSync(join(data, 'setups'))).toHaveLength(setups.length + 1);
});

test('one contract, with the name copied in capitals from the signature block: the old name is not left in a saved template', async () => {
  const fields = answersFor('palmetto', { selling_company_name: 'PALMETTO DRYWALL & FRAMING CO.' });
  const setup = (await post('/api/setups', { files: [upload('palmetto')], fields })).json();
  const response = await post('/api/templates', { setupId: setup.id, name: 'Capitals', fields, placeChoices: [], clauseChoices: [] });
  const saved = response.statusCode === 201 ? (await get(`/api/templates/${response.json().id}/document`)).rawPayload : null;

  expect(saved ? packageText(saved) : '').not.toMatch(/Palmetto/);
}, 30_000);

test('unknown ids and pages are 404 with a message to show', async () => {
  const unknown = '00000000-0000-4000-8000-000000000000';
  const responses = [
    await post('/api/contracts', { templateId: unknown, values: {} }),
    ...await Promise.all([
      `/api/templates/${unknown}/document`, `/api/contracts/${unknown}/document`, `/api/contracts/${unknown}/document?download=1`,
      `/api/contracts/..%2Ftemplates%2F${templateId}/document`, '/api/nothing',
    ].map(get)),
  ];

  for (const response of responses) {
    expect(response.statusCode).toBe(404);
    expect(response.json().error).toEqual({ code: 'NOT_FOUND', message: expect.any(String) });
  }
});

test('a value that is not text is 400', async () => {
  const response = await app.inject({ method: 'POST', url: '/api/contracts', payload: { templateId, values: { scope_amount: 638000 } } });

  expect([response.statusCode, response.json().error.code]).toEqual([400, 'INVALID_REQUEST']);
});
