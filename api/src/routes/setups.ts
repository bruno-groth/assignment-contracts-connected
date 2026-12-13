import type { FastifyInstance } from 'fastify';
import { suggestFields } from '../ai/suggestions.ts';
import { readContract } from '../contract/reader.ts';
import type { Storage } from '../storage/storage.ts';
import { reviewWithProblem, type Answers, type FieldAnswer, type UploadedFile } from '../template/setup.ts';
import { toApiError } from './errors.ts';

const MAX_FILES_SIZE = 15 * 1024 * 1024;
// Base64 makes files a third larger. The rest is room for the answers.
const MAX_BODY_SIZE = MAX_FILES_SIZE / 3 * 4 + 1024 * 1024;

const place = { part: { type: 'string' }, index: { type: 'integer' } };
export const answersSchema = {
  fields: {
    type: 'array',
    items: {
      type: 'object',
      required: ['code', 'sourceText'],
      properties: { code: { type: 'string' }, sourceText: { type: ['string', 'null'] }, keepAsIs: { type: 'boolean' } },
    },
  },
  placeChoices: {
    type: 'array',
    items: {
      type: 'object',
      required: ['part', 'index', 'start', 'code'],
      properties: { ...place, start: { type: 'integer' }, code: { type: 'string' } },
    },
  },
  clauseChoices: {
    type: 'array',
    items: { type: 'object', required: ['part', 'index', 'contract'], properties: { ...place, contract: { type: 'integer' } } },
  },
};

const newSetupSchema = {
  type: 'object',
  required: ['files'],
  properties: {
    files: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['name', 'content'],
        properties: { name: { type: 'string', minLength: 1, maxLength: 255 }, content: { type: 'string' } },
      },
    },
    fields: answersSchema.fields,
  },
};

interface NewSetup {
  files: { name: string; content: string }[];
  fields?: FieldAnswer[];
}

export function setupRoutes(app: FastifyInstance, storage: Storage): void {
  app.post<{ Body: NewSetup }>('/api/setups', { bodyLimit: MAX_BODY_SIZE, schema: { body: newSetupSchema } }, async (request, reply) => {
    const files = request.body.files.map(({ name, content }) => ({ name, content: Buffer.from(content, 'base64') }));
    const size = files.reduce((total, { content }) => total + content.length, 0);
    if (size > MAX_FILES_SIZE) throw Object.assign(new Error('Files too large'), { statusCode: 413 });

    const { fields } = request.body;
    // Also refuses a file that cannot be used, before anything is sent to the AI.
    let review = reviewForScreen(files, { fields: fields ?? [] });
    let suggestedBy: 'gemini' | 'openrouter' | null = null;
    if (!fields) {
      const suggestions = await suggestFields(readContract(files[0]?.content ?? new Uint8Array()));
      suggestedBy = suggestions.suggestedBy;
      review = reviewForScreen(files, {
        fields: Object.entries(suggestions.values).map(([code, sourceText]) => ({ code, sourceText })),
      });
    }
    return reply.code(201).send({ id: await storage.saveSetup(files), suggestedBy, ...review });
  });

  app.post<{ Params: { id: string }; Body: Answers }>('/api/setups/:id/check', {
    schema: { body: { type: 'object', required: ['fields'], properties: answersSchema } },
  }, async (request) => reviewForScreen(await storage.readSetup(request.params.id), request.body));
}

function reviewForScreen(files: UploadedFile[], answers: Answers) {
  const { problem, ...review } = reviewWithProblem(files, answers);
  return { ...review, problem: problem && toApiError(problem) };
}
