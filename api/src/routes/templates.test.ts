import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, expect, test, vi } from 'vitest';
import { ContractError } from '../contract/errors.ts';
import { fillContract } from '../template/filler.ts';
import { answersFor, BODY, editPart, FILES, NOT_IN_SAMPLES, startTestApi, textAt, upload } from './testing.ts';

// Saving is refused in every test here, so no file is filled for real. contracts.test.ts does that.
vi.mock('../template/filler.ts', async (load) => ({ ...await load<typeof import('../template/filler.ts')>(), fillContract: vi.fn() }));
beforeEach(() => { vi.mocked(fillContract).mockReset(); });

const { data, get, post } = startTestApi();

const START = 'project_estimated_start_date';
const EFFECTIVE = 'scope_effective_date';
const otherClause = editPart(FILES.summit, BODY, 'Time is of the essence.', 'Time is strictly of the essence.');
const sameDates = editPart(FILES.palmetto, BODY, 'June 1, 2026', 'May 11, 2026');
const wrongDate = editPart(FILES.summit, BODY, '03/02/2026', '03/05/2026');
const wrongWords = editPart(FILES.palmetto, BODY, 'Four Hundred Twelve Thousand', 'Four Hundred Thirteen Thousand');

async function save(files: object[], fields: object[]) {
  const setup = await post('/api/setups', { files, fields });
  const { id } = setup.json();
  return { setupId: id, response: await post('/api/templates', { setupId: id, name: 'Subcontract', fields, placeChoices: [], clauseChoices: [] }) };
}

/** Nothing is saved, and the setup is still there to correct. */
async function expectNothingSaved(setupId: string) {
  expect((await get('/api/templates')).json()).toEqual({ templates: [], projects: [], retainageSeen: [] });
  expect(existsSync(join(data, 'templates')) ? readdirSync(join(data, 'templates')) : []).toEqual([]);
  expect((await post(`/api/setups/${setupId}/check`, { fields: [] })).statusCode).toBe(200);
}

test.each([
  ['FIELDS_MISSING', [upload('palmetto')], answersFor('palmetto', { scope_name: undefined }), { fields: ['scope_name'] }],
  ['NAME_NOT_CONFIRMED', [upload('palmetto')], answersFor('palmetto', { selling_company_name: 'Palmetto Drywall & Framing' }), { fields: ['selling_company_name'] }],
  ['PLACE_NOT_CHOSEN', [upload('palmetto', sameDates)], answersFor('palmetto', { [START]: 'May 11, 2026' }),
    { fields: expect.arrayContaining([START, EFFECTIVE]), sentence: textAt(sameDates, BODY, 2) }],
  ['CLAUSE_NOT_CHOSEN', [upload('palmetto'), upload('summit', otherClause)], answersFor('palmetto', NOT_IN_SAMPLES), { sentence: textAt(FILES.palmetto, BODY, 23) }],
  ['VALUE_UNCLEAR', [upload('palmetto'), upload('summit', wrongDate)], answersFor('palmetto'), { file: 'summit.docx', fields: [EFFECTIVE] }],
  ['AMOUNT_MISMATCH', [upload('palmetto', wrongWords)], answersFor('palmetto'), { file: 'palmetto.docx', sentence: textAt(wrongWords, BODY, 21) }],
])('%s: 422 with what to correct, and nothing is saved', async (code, files, fields, details) => {
  const { setupId, response } = await save(files, fields);

  expect(response.statusCode).toBe(422);
  expect(response.json().error).toMatchObject({ code, message: expect.any(String), ...details });
  expect(fillContract).not.toHaveBeenCalled();
  await expectNothingSaved(setupId);
});

test.each([
  ['WORDING_CHANGED', () => Promise.resolve(FILES.palmetto)],
  ['FILL_FAILED', () => Promise.reject(new ContractError('FILL_FAILED', 'Not created.', { cause: new Error('Palmetto') }))],
])('%s: 500 without technical details or contract text, and nothing is saved', async (code, result) => {
  vi.mocked(fillContract).mockImplementationOnce(result);
  const { setupId, response } = await save([upload('palmetto')], answersFor('palmetto'));

  expect(response.statusCode).toBe(500);
  expect(response.json()).toEqual({ error: { code, message: expect.any(String) } });
  expect(response.body).not.toContain('Palmetto');
  await expectNothingSaved(setupId);
});

test('an unknown setup is 404, and an empty name is 400', async () => {
  const body = { setupId: '00000000-0000-4000-8000-000000000000', name: 'Subcontract', fields: [], placeChoices: [], clauseChoices: [] };

  const unknown = await post('/api/templates', body);
  expect([unknown.statusCode, unknown.json().error.code]).toEqual([404, 'NOT_FOUND']);
  const unnamed = await post('/api/templates', { ...body, name: '  ' });
  expect([unnamed.statusCode, unnamed.json().error.code]).toEqual([400, 'INVALID_REQUEST']);
});
