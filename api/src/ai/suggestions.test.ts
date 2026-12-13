import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { readContract } from '../contract/reader.ts';

const contract = readContract(
  new Uint8Array(
    readFileSync(new URL('../../../.claude/context/challenge/docs/subcontract-palmetto-drywall.docx', import.meta.url)),
  ),
);
const contractText = contract.paragraphs.map(({ text }) => text).join('\n');

const GEMINI_KEY = 'gemini-secret-key';
const OPENROUTER_KEY = 'openrouter-secret-key';
const LIMITS = { gemini: 40, modelList: 40, openRouter: 40 };
const NOTHING = { suggestedBy: null, values: {} };

const pair = (code: string, value: string) => ({ code, value });
const GOOD = [pair('project_number', 'NB-2026-047'), pair('selling_company_name', 'Palmetto Drywall & Framing Co.')];
const GOOD_VALUES = { project_number: 'NB-2026-047', selling_company_name: 'Palmetto Drywall & Framing Co.' };
const INVENTED = [pair('project_name', 'Harbor View Tower')];

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

type Reply = (signal: AbortSignal) => Promise<Response>;

const json = (body: unknown, status = 200): Reply => async () => new Response(JSON.stringify(body), { status });
const raw = (text: string): Reply => async () => new Response(text);
const networkError: Reply = async () => {
  throw new TypeError(`fetch failed for ${GEMINI_KEY} ${OPENROUTER_KEY} ${contractText}`);
};
const noAnswer: Reply = (signal) =>
  new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
/** The status arrives, but the body never ends. */
const stalledBody: Reply = async (signal) =>
  new Response(new ReadableStream({ start: (body) => signal.addEventListener('abort', () => body.error(signal.reason)) }));

const geminiText = (text: string, status = 'completed') =>
  json({
    status,
    steps: [
      { type: 'thought', content: [{ type: 'text', text: 'Thinking' }] },
      { type: 'model_output', content: [{ type: 'text', text }] },
    ],
  });
const geminiPairs = (blanks: unknown, status?: string) => geminiText(JSON.stringify({ blanks }), status);

const choice = (content: string | null, more: object = {}) =>
  json({ choices: [{ finish_reason: 'stop', message: { content }, ...more }] });
const routerPairs = (blanks: unknown, more?: object) => choice(JSON.stringify({ blanks }), more);

const model = (id: string, more: object = {}) => ({
  id,
  pricing: { prompt: '0', completion: '0' },
  architecture: { output_modalities: ['text'] },
  supported_parameters: ['structured_outputs'],
  ...more,
});
const modelList = (...ids: string[]) => json({ data: ids.map((id) => model(id)) });

const errorQuotingSecrets = json(
  { error: { code: 429, message: `${GEMINI_KEY} ${OPENROUTER_KEY} ${contractText}` } }, 429,
);

let gemini: Reply;
let models: Reply;
/** Any model that is not listed here fails. */
let router: Record<string, Reply>;
let requests: { url: string; headers: Headers; body: any }[];
let logged: string[];
let api: typeof import('./suggestions.ts');

const urls = () => requests.map(({ url }) => url);
const triedModels = () => requests.filter(({ url }) => url.endsWith('/chat/completions')).map(({ body }) => body.model);

beforeEach(async () => {
  gemini = errorQuotingSecrets;
  models = modelList('a:free', 'b:free', 'c:free', 'd:free');
  router = {};
  requests = [];
  logged = [];

  // The container can have real keys, so each test sets its own.
  vi.stubEnv('GEMINI_API_KEY', GEMINI_KEY);
  vi.stubEnv('OPENROUTER_API_KEY', OPENROUTER_KEY);
  vi.stubEnv('GEMINI_MODEL', '');
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args.map(String).join(' ')));
  }
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    const body = init.body ? JSON.parse(init.body as string) : undefined;
    requests.push({ url, headers: new Headers(init.headers), body });
    if (url.startsWith('https://generativelanguage.googleapis.com/')) return gemini(init.signal!);
    if (url === 'https://openrouter.ai/api/v1/models') return models(init.signal!);
    return (router[body.model] ?? errorQuotingSecrets)(init.signal!);
  });

  // The last model tried is kept in the module, so each test loads a new one.
  vi.resetModules();
  api = await import('./suggestions.ts');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Gemini', () => {
  test('keeps the values from the contract, drops an invented one and does not call OpenRouter', async () => {
    gemini = geminiPairs([...GOOD, ...INVENTED]);

    expect(await api.suggestFields(contract, LIMITS)).toEqual({ suggestedBy: 'gemini', values: GOOD_VALUES });
    expect(requests).toHaveLength(1);
  });

  test.each<[string, Reply]>([
    ['HTTP 429', errorQuotingSecrets],
    ['a network error', networkError],
    ['no answer in time', noAnswer],
    ['a body that stalls', stalledBody],
    ['a body that is not JSON', raw('<html>Bad gateway</html>')],
    ['model text that is not JSON', geminiText('Palmetto Drywall & Framing Co.')],
    ['status "incomplete" with good pairs', geminiPairs(GOOD, 'incomplete')],
    ['no steps', json({ status: 'completed' })],
    ['no pairs', geminiPairs([])],
    ['only invented values', geminiPairs(INVENTED)],
    ['pairs in the wrong shape', geminiPairs([null, 'text', { code: 'project_number' }, { code: 1, value: 2 }])],
  ])('is called once and then OpenRouter answers, after %s', async (_, reply) => {
    gemini = reply;
    router['a:free'] = routerPairs(GOOD);

    expect(await api.suggestFields(contract, LIMITS)).toEqual({ suggestedBy: 'openrouter', values: GOOD_VALUES });
    expect(urls().filter((url) => url.includes('googleapis'))).toHaveLength(1);
    expect(triedModels()).toEqual(['a:free']);
  });
});

describe('OpenRouter', () => {
  const goodChoice = { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ blanks: GOOD }) } }] };

  test.each<[string, Reply]>([
    ['HTTP 503 with good pairs', json(goodChoice, 503)],
    ['a 200 with an error beside good pairs', json({ ...goodChoice, error: { code: 502 } })],
    ['a 200 with an error in the choice', routerPairs(GOOD, { error: { code: 502 } })],
    ['content null', choice(null)],
    ['finish_reason "length" with good pairs', routerPairs(GOOD, { finish_reason: 'length' })],
    ['no choices', json({})],
    ['text that is not JSON', choice('Here are the values')],
    ['only invented values', routerPairs(INVENTED)],
    ['no answer in time', noAnswer],
    ['a body that stalls', stalledBody],
  ])('moves to the next model after %s', async (_, reply) => {
    router = { 'a:free': reply, 'b:free': routerPairs(GOOD) };

    expect(await api.suggestFields(contract, LIMITS)).toEqual({ suggestedBy: 'openrouter', values: GOOD_VALUES });
    expect(triedModels()).toEqual(['a:free', 'b:free']);
  });

  test('tries three models at most, each once, and then returns nothing', async () => {
    expect(await api.suggestFields(contract, LIMITS)).toEqual(NOTHING);
    expect(triedModels()).toEqual(['a:free', 'b:free', 'c:free']);
  });

  test('tries each model once when there are fewer than three', async () => {
    models = modelList('a:free', 'b:free');

    expect(await api.suggestFields(contract, LIMITS)).toEqual(NOTHING);
    expect(triedModels()).toEqual(['a:free', 'b:free']);
  });

  test('starts after the last model tried, whether it failed or answered', async () => {
    await api.suggestFields(contract, LIMITS); // a, b and c fail
    router['a:free'] = routerPairs(GOOD);
    await api.suggestFields(contract, LIMITS); // d fails and a answers
    await api.suggestFields(contract, LIMITS); // b, c and d fail

    expect(triedModels()).toEqual(['a:free', 'b:free', 'c:free', 'd:free', 'a:free', 'b:free', 'c:free', 'd:free']);
  });

  test('starts with the first model when the last one tried is no longer offered', async () => {
    models = modelList('old:free');
    await api.suggestFields(contract, LIMITS);
    models = modelList('a:free', 'b:free');
    await api.suggestFields(contract, LIMITS);

    expect(triedModels()).toEqual(['old:free', 'a:free', 'b:free']);
  });

  test('uses only free text models with structured outputs', async () => {
    models = json({
      data: [
        model('paid'),
        model('~alias:free'),
        model('priced:free', { pricing: { prompt: '0', completion: '0.1' } }),
        model('image:free', { architecture: { output_modalities: ['text', 'image'] } }),
        model('unstructured:free', { supported_parameters: ['tools'] }),
        model('incomplete:free', { pricing: undefined, architecture: undefined, supported_parameters: undefined }),
        model('good:free'),
      ],
    });
    await api.suggestFields(contract, LIMITS);

    expect(triedModels()).toEqual(['good:free']);
  });

  test.each<[string, Reply]>([
    ['fails', json({}, 500)],
    ['does not answer in time', noAnswer],
    ['has another shape', json({ models: [] })],
    ['is empty', modelList()],
    ['has no usable model', json({ data: [model('paid')] })],
  ])('makes one attempt with openrouter/free when the model list %s', async (_, reply) => {
    models = reply;

    expect(await api.suggestFields(contract, LIMITS)).toEqual(NOTHING);
    expect(triedModels()).toEqual(['openrouter/free']);
  });
});

describe('keys', () => {
  test.each([['unset', undefined], ['empty', '']])('makes no network call when both keys are %s', async (_, key) => {
    vi.stubEnv('GEMINI_API_KEY', key);
    vi.stubEnv('OPENROUTER_API_KEY', key);

    expect(await api.suggestFields(contract, LIMITS)).toEqual(NOTHING);
    expect(requests).toEqual([]);
  });

  test('calls only Gemini when only Gemini has a key', async () => {
    vi.stubEnv('OPENROUTER_API_KEY', '');

    expect(await api.suggestFields(contract, LIMITS)).toEqual(NOTHING);
    expect(urls()).toEqual(['https://generativelanguage.googleapis.com/v1beta/interactions']);
  });

  test('calls only OpenRouter when only OpenRouter has a key', async () => {
    vi.stubEnv('GEMINI_API_KEY', '');
    router['a:free'] = routerPairs(GOOD);

    expect(await api.suggestFields(contract, LIMITS)).toEqual({ suggestedBy: 'openrouter', values: GOOD_VALUES });
    expect(urls()).toEqual(['https://openrouter.ai/api/v1/models', 'https://openrouter.ai/api/v1/chat/completions']);
  });
});

describe('privacy', () => {
  // Short texts are left out, because labels such as "Project Number" are also in our own prompt.
  const longTexts = contract.paragraphs.map(({ text }) => text).filter((text) => text.length > 20);

  test('sends the contract only as user input, and each key only to its own provider', async () => {
    await api.suggestFields(contract, LIMITS);
    const [toGemini, toList, toRouter] = requests;
    const [system, user, ...others] = toRouter!.body.messages;
    const { input, ...restOfGemini } = toGemini!.body;

    expect([input, user]).toEqual([contractText, { role: 'user', content: contractText }]);
    expect([system.role, others]).toEqual(['system', []]);
    expect(restOfGemini.store).toBe(false);
    const instructions = JSON.stringify([restOfGemini, system, { ...toRouter!.body, messages: [] }]);
    expect(longTexts.filter((text) => instructions.includes(JSON.stringify(text).slice(1, -1)))).toEqual([]);
    expect(instructions).not.toMatch(/Palmetto|Lakewood|NB-2026/i);

    expect(toGemini!.headers.get('x-goog-api-key')).toBe(GEMINI_KEY);
    expect(toRouter!.headers.get('authorization')).toBe(`Bearer ${OPENROUTER_KEY}`);
    expect(JSON.stringify([toGemini!.url, [...toGemini!.headers], toGemini!.body])).not.toContain(OPENROUTER_KEY);
    expect(JSON.stringify([toRouter!.url, [...toRouter!.headers], toRouter!.body])).not.toContain(GEMINI_KEY);
    expect([...toList!.headers]).toEqual([]);
  });

  test.each<[string, Reply, Reply]>([
    ['good answers', geminiPairs(GOOD), routerPairs(GOOD)],
    ['errors that quote them', errorQuotingSecrets, errorQuotingSecrets],
    ['error codes that quote them', json({ error: { code: contractText } }, 400), choice('', { error: { code: GEMINI_KEY } })],
    ['network errors that quote them', networkError, networkError],
    ['answers that are not JSON', geminiText('Palmetto Drywall'), choice('Palmetto Drywall')],
  ])('logs no key, contract text or value after %s', async (_, geminiReply, routerReply) => {
    gemini = geminiReply;
    router = { 'a:free': routerReply, 'b:free': routerReply };
    await api.suggestFields(contract, LIMITS);
    vi.stubEnv('GEMINI_API_KEY', '');
    await api.suggestFields(contract, LIMITS);
    const log = logged.join('\n');

    expect(log).toMatch(/gemini-3\.8-flash/);
    expect(log).toMatch(/a:free/);
    expect(log).not.toMatch(/secret|Palmetto|NB-2026/i);
    expect(longTexts.filter((text) => log.includes(text))).toEqual([]);
  });

  test('logs the status and error code of a failure', async () => {
    await api.suggestFields(contract, LIMITS);

    expect(logged[0]).toMatch(/gemini.*429/);
  });
});

describe('checkPairs', () => {
  const [first, second] = contract.paragraphs.filter(({ part, text }) => part === 'word/document.xml' && text.length > 40);

  test('keeps exact values of every type, without the spaces around them', () => {
    const values = {
      selling_company_default_signer_title: 'Managing Member',
      project_estimated_start_date: 'June 1, 2026',
      scope_amount: '$412,750.00',
      scope_retainage_percentage: 'five percent (5%)',
      scope_contract_number: 'NB-2026-047-SC-005',
    };

    expect(api.checkPairs(contract, Object.entries(values).map(([code, value]) => pair(code, ` ${value} `)))).toEqual(values);
  });

  test.each([
    ['an unknown code', 'project_phone', 'NB-2026-047'],
    ['a code from Object.prototype', 'constructor', 'NB-2026-047'],
    ['our own company name', 'buying_company_name', 'Northgate Builders, Inc.'],
    ['the amount in words', 'scope_amount_in_words', 'Four Hundred Twelve Thousand Seven Hundred Fifty and 00/100 Dollars'],
    ['an invented value', 'project_name', 'Harbor View Tower'],
    ['an empty value', 'project_name', '  '],
    ['a value in another case', 'project_name', 'lakewood elementary school addition'],
    ['a real date in a form the contract does not use', 'project_estimated_start_date', '2026-06-01'],
    ['part of a longer number', 'scope_contract_number', 'NB-2026-047-SC-00'],
    ['two paragraphs joined by a line break', 'scope_description', `${first!.text}\n${second!.text}`],
    ['two paragraphs joined by a space', 'scope_description', `${first!.text} ${second!.text}`],
    ['a date that does not parse', 'project_estimated_start_date', 'Lakewood Elementary School Addition'],
    ['an amount that does not parse', 'scope_amount', 'Four Hundred Twelve Thousand Seven Hundred Fifty'],
    ['a percentage that does not parse', 'scope_retainage_percentage', 'five percent'],
  ])('drops %s and keeps the rest', (_, code, value) => {
    expect(api.checkPairs(contract, [pair(code, value), ...GOOD])).toEqual(GOOD_VALUES);
  });

  test('counts identical duplicates once and drops every value of a conflicting field', () => {
    const start = (value: string) => pair('project_estimated_start_date', value);

    expect(api.checkPairs(contract, [...GOOD, ...GOOD])).toEqual(GOOD_VALUES);
    // Both dates are in the contract.
    expect(api.checkPairs(contract, [start('June 1, 2026'), start('October 30, 2026'), start('June 1, 2026'), ...GOOD]))
      .toEqual(GOOD_VALUES);
  });

  test.each([undefined, null, 'text', {}])('returns nothing for %s instead of pairs', (pairs) => {
    expect(api.checkPairs(contract, pairs)).toEqual({});
  });
});
