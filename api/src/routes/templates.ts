import type { FastifyInstance } from 'fastify';
import { readContract } from '../contract/reader.ts';
import { nextNumber } from '../storage/company.ts';
import type { Storage } from '../storage/storage.ts';
import { createTemplate, type Answers } from '../template/setup.ts';
import { answersSchema } from './setups.ts';

export const WORD_DOCUMENT = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

const newTemplateSchema = {
  type: 'object',
  required: ['setupId', 'name', 'fields', 'placeChoices', 'clauseChoices'],
  properties: { setupId: { type: 'string' }, name: { type: 'string', pattern: '\\S', maxLength: 200 }, ...answersSchema },
};

export function templateRoutes(app: FastifyInstance, storage: Storage): void {
  app.post<{ Body: Answers & { setupId: string; name: string } }>('/api/templates', { schema: { body: newTemplateSchema } }, async (request, reply) => {
    const { setupId, name, ...answers } = request.body;
    const { file, template, company } = await createTemplate(await storage.readSetup(setupId), answers, name.trim());
    // The template comes last, so that an error never leaves one that she was told is not saved.
    await storage.updateCompany(company);
    const id = await storage.saveTemplate(file, template);
    // It is saved now, and the next start of the API deletes what is left of the setup.
    await storage.deleteSetup(setupId).catch((error: unknown) => request.log.error(error));
    return reply.code(201).send({ id, name: template.name, wording: { paragraphs: readContract(file).paragraphs.length } });
  });

  app.get('/api/templates', async () => {
    const [templates, { projects, retainageSeen }] = await Promise.all([storage.listTemplates(), storage.readCompany()]);
    return {
      templates: templates.map(({ id, name, fields }) => ({ id, name, fields })),
      projects: projects.map((project) => ({ ...project, suggestedNumber: nextNumber(project.highestSubcontractNumber) })),
      retainageSeen,
    };
  });

  app.get<{ Params: { id: string } }>('/api/templates/:id/document', async (request, reply) =>
    reply.type(WORD_DOCUMENT).send(await storage.readTemplateFile(request.params.id)));
}
