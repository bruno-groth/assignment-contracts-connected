import { buildApp } from './app.ts';

// 0.0.0.0 is needed inside the container; compose.yaml only publishes it on localhost.
await buildApp().listen({ host: '0.0.0.0', port: 3000 });
