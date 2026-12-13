import { join } from 'node:path';
import Fastify from 'fastify';
import { contractRoutes } from './routes/contracts.ts';
import { sendError, sendNotFound } from './routes/errors.ts';
import { setupRoutes } from './routes/setups.ts';
import { templateRoutes } from './routes/templates.ts';
import { Storage } from './storage/storage.ts';

export const DATA_FOLDER = join(import.meta.dirname, '../../data');

export function buildApp(storage = new Storage(DATA_FOLDER)) {
  // Without coercion, a wrong type is refused instead of turned into text.
  const app = Fastify({ logger: true, ajv: { customOptions: { coerceTypes: false } } });
  app.setErrorHandler(sendError);
  app.setNotFoundHandler(sendNotFound);

  app.get('/api/health', async () => ({ status: 'ok' }));
  setupRoutes(app, storage);
  templateRoutes(app, storage);
  contractRoutes(app, storage);

  return app;
}
