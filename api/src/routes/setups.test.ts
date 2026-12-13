import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8 } from 'fflate';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import type { PlaceChoice, ReviewedField, SharedPlace } from '../template/setup.ts';
import { answersFor, BODY, editPart, FILES, FOOTER, HEADER, NOT_IN_SAMPLES, startTestApi, textAt, upload, VALUES } from './testing.ts';

const { data, network, post } = startTestApi();

const setUp = (files: object[], fields?: object[]) => post('/api/setups', { files, ...(fields && { fields }) });
const savedSetups = () => (existsSync(join(data, 'setups')) ? readdirSync(join(data, 'setups')) : []);
const rowOf = (review: { fields: ReviewedField[] }, code: string) => review.fields.find((field) => field.code === code);

beforeEach(() => { network.mockClear(); });

describe('POST /api/setups', () => {
  const samples = [upload('palmetto'), upload('summit'), upload('gulfstream')];

  test('three samples with answers: every row is found, nothing is open and no AI is called', async () => {
    const response = await setUp(samples, answersFor('palmetto'));

    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ suggestedBy: null, sharedPlaces: [], clauses: [], fixedDates: [], problem: null });
    expect(response.json().fields.filter(({ status }: ReviewedField) => status !== 'found').map(({ code }: ReviewedField) => code).sort())
      .toEqual(Object.keys(NOT_IN_SAMPLES).sort());
    expect(network).not.toHaveBeenCalled();
  });

  test('without answers, the suggestions of the AI are the rows, and only the first contract is sent to it', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const blanks = [
      { code: 'selling_company_name', value: VALUES.palmetto.selling_company_name },
      { code: 'project_name', value: 'Harbor View Tower' },
    ];
    network.mockResolvedValueOnce(new Response(JSON.stringify({
      status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ blanks }) }] }],
    })));
    const review = (await setUp(samples)).json();
    vi.stubEnv('GEMINI_API_KEY', '');

    expect(review.suggestedBy).toBe('gemini');
    expect(rowOf(review, 'selling_company_name')).toMatchObject({ status: 'found', sourceText: VALUES.palmetto.selling_company_name });
    expect(rowOf(review, 'project_name')).toMatchObject({ status: 'not_found', sourceText: null });
    expect(network).toHaveBeenCalledTimes(1);
    const sent = String(network.mock.calls[0]![1]!.body);
    expect(sent).toContain('Palmetto');
    expect(sent).not.toMatch(/Summit Ridge|Gulfstream/);
  });

  test('when the AI fails, the rows come back empty', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const response = await setUp([upload('palmetto')]);
    vi.stubEnv('GEMINI_API_KEY', '');

    expect(network).toHaveBeenCalled();
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ suggestedBy: null, problem: null });
    expect(response.json().fields.every(({ status, sourceText }: ReviewedField) => status === 'not_found' && sourceText === null)).toBe(true);
  });

  test.each([
    ['a file that is not a Word document', 400, 'NOT_A_WORD_FILE', strToU8('This is only text.')],
    ['tracked changes', 422, 'HAS_TRACKED_CHANGES', editPart(FILES.summit, FOOTER, '</w:p>', '<w:ins w:id="1"><w:r><w:t>x</w:t></w:r></w:ins></w:p>')],
    ['content controls', 422, 'HAS_CONTENT_CONTROLS', editPart(FILES.summit, HEADER, '</w:p>', '<w:sdt><w:sdtContent><w:r><w:t>x</w:t></w:r></w:sdtContent></w:sdt></w:p>')],
    ['another number of paragraphs', 422, 'DIFFERENT_LAYOUT', editPart(FILES.summit, FOOTER, '</w:ftr>', '<w:p><w:r><w:t>Added line.</w:t></w:r></w:p></w:ftr>')],
  ])('%s: an error with the file name, nothing sent to the AI and nothing saved', async (_case, status, code, content) => {
    vi.stubEnv('GEMINI_API_KEY', 'test-key');
    const before = savedSetups();
    const response = await setUp([upload('palmetto'), upload('summit', content)]);
    vi.stubEnv('GEMINI_API_KEY', '');

    expect(response.statusCode).toBe(status);
    expect(response.json()).toEqual({ error: { code, message: expect.stringContaining('summit.docx'), file: 'summit.docx' } });
    expect(network).not.toHaveBeenCalled();
    expect(savedSetups()).toEqual(before);
  });

  test.each([
    ['files of more than 15 MB', 15 * 1024 * 1024 + 1],
    ['a request over the limit of the server', 18 * 1024 * 1024],
  ])('%s: 413 with a plain message', async (_case, size) => {
    const response = await setUp([{ name: 'large.docx', content: Buffer.alloc(size).toString('base64') }]);

    expect(response.statusCode).toBe(413);
    expect(response.json().error).toMatchObject({ code: 'TOO_LARGE', message: expect.stringContaining('15 MB') });
  });

  test.each([
    ['no files', { files: [] }],
    ['a file without a name', { files: [{ content: '' }] }],
    ['a number as an answer', { files: [upload('palmetto')], fields: [{ code: 'scope_amount', sourceText: 412750 }] }],
  ])('%s: 400 INVALID_REQUEST', async (_case, body) => {
    const response = await post('/api/setups', body);

    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('INVALID_REQUEST');
  });
});

describe('POST /api/setups/:id/check', () => {
  const START = 'project_estimated_start_date';
  const EFFECTIVE = 'scope_effective_date';

  async function check(files: object[], answers: object) {
    const { id } = (await setUp(files, [])).json();
    const response = await post(`/api/setups/${id}/check`, answers);
    expect(response.statusCode).toBe(200);
    return response.json();
  }

  test('an unknown setup, or an id that is not ours: 404', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', 'x', '..%2F..%2Ftemplates']) {
      const response = await post(`/api/setups/${id}/check`, { fields: [] });
      expect(response.statusCode, id).toBe(404);
      expect(response.json().error.code).toBe('NOT_FOUND');
    }
  });

  test('a copied text that is not in the contract is a row, not an error', async () => {
    const review = await check([upload('palmetto')], { fields: answersFor('palmetto', { project_owner_name: 'Someone Else, LLC' }) });

    expect(review.problem).toBeNull();
    expect(rowOf(review, 'project_owner_name')).toMatchObject({ status: 'not_found', sourceText: 'Someone Else, LLC' });
  });

  test('two fields with the same date: each place is listed, and is settled by her choice', async () => {
    const files = [upload('palmetto', editPart(FILES.palmetto, BODY, 'June 1, 2026', 'May 11, 2026'))];
    const fields = answersFor('palmetto', { [START]: 'May 11, 2026' });
    const { sharedPlaces } = await check(files, { fields }) as { sharedPlaces: SharedPlace[] };

    expect(sharedPlaces.map(({ index, choice }) => [index, choice])).toEqual([[2, null], [23, null], [46, null], [48, null]]);
    for (const { options, sentence, text } of sharedPlaces) {
      expect(options.map(({ code }) => code).sort()).toEqual([START, EFFECTIVE].sort());
      expect(sentence).toContain(text);
    }

    const placeChoices: PlaceChoice[] = sharedPlaces.map(({ part, index, start }) => ({ part, index, start, code: index === 23 ? START : EFFECTIVE }));
    const settled = await check(files, { fields, placeChoices }) as { sharedPlaces: SharedPlace[] };
    expect(settled.sharedPlaces.map(({ choice }) => choice)).toEqual([EFFECTIVE, START, EFFECTIVE, EFFECTIVE]);
  });

  test.each([
    ['AMOUNT_MISMATCH', 'One Million Two Hundred Eighty-Four', 'One Million Two Hundred Eighty-Five', {}, 'scope_amount', 21],
    ['RETAINAGE_MISMATCH', 'ten percent (10%)', 'five percent (10%)', { scope_retainage_percentage: 'five percent (10%)' }, 'scope_retainage_percentage', 26],
  ])('%s comes back as a problem with the sentence, together with the rows', async (code, from, to, changes, field, index) => {
    const content = editPart(FILES.summit, BODY, from, to);
    const { problem, fields } = await check([upload('summit', content)], { fields: answersFor('summit', changes) });

    expect(problem).toMatchObject({ code, file: 'summit.docx', fields: [field], sentence: textAt(content, BODY, index) });
    expect(rowOf({ fields }, 'selling_company_name')).toMatchObject({ sourceText: VALUES.summit.selling_company_name });
    expect(fields).toHaveLength(20);
  });

  test('a value that disagrees in another contract is a VALUE_UNCLEAR problem about that file', async () => {
    const files = [upload('palmetto'), upload('summit', editPart(FILES.summit, BODY, '03/02/2026', '03/05/2026'))];
    const { problem, fields } = await check(files, { fields: answersFor('palmetto') });

    expect(problem).toMatchObject({ code: 'VALUE_UNCLEAR', file: 'summit.docx', fields: [EFFECTIVE] });
    expect(problem.sentence.split(' / ')).toHaveLength(2);
    expect(fields).toHaveLength(20);
  });

  describe('dates that stay the same in every new contract', () => {
    const signedLater = upload('palmetto', editPart(FILES.palmetto, BODY, '05/11/2026', '05/14/2026'));

    test('one contract signed on another day than its effective date: its date lines', async () => {
      const { fixedDates, problem } = await check([signedLater], { fields: answersFor('palmetto') });

      expect(problem).toBeNull();
      expect([...new Set(fixedDates)]).toEqual(['Date: 05/14/2026']);
    });

    test('nothing is listed while a field has no answer', async () => {
      expect(await check([signedLater], { fields: answersFor('palmetto', { scope_name: undefined }) })).toMatchObject({ fixedDates: [] });
    });

    test('a date in a wording that can be chosen is listed only once it is picked', async () => {
      const summit = editPart(FILES.summit, BODY, 'Time is of the essence.', 'Time is of the essence from January 5, 2026.');
      const files = [upload('palmetto'), upload('summit', summit)];
      const fields = answersFor('palmetto', NOT_IN_SAMPLES);
      const datesWith = async (contract?: number) =>
        (await check(files, { fields, clauseChoices: contract === undefined ? [] : [{ part: BODY, index: 23, contract }] })).fixedDates;

      expect(await datesWith()).toEqual([]);
      expect(await datesWith(0)).toEqual([]);
      expect(await datesWith(1)).toEqual([expect.stringMatching(/on \[Start Date\] .* from January 5, 2026\.$/)]);
    });
  });
});
