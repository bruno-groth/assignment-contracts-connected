import { buildApp, DATA_FOLDER } from './app.ts';
import { Storage } from './storage/storage.ts';

const storage = new Storage(DATA_FOLDER);
await storage.deleteAbandoned();

// 0.0.0.0 is needed inside the container; compose.yaml only publishes it on localhost.
await buildApp(storage).listen({ host: '0.0.0.0', port: 3000 });
