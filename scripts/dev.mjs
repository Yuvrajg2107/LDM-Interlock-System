import { createServer } from 'node:http';
import { createServer as createViteServer } from 'vite';
import { createHandler } from '../server/http.mjs';

const api = createServer(createHandler());
api.listen(3001, '127.0.0.1');
api.on('error', (error) => {
  console.error('API server could not start:', error.message);
  process.exit(1);
});
const vite = await createViteServer();
await vite.listen();
console.log('Interlock console: http://127.0.0.1:5173');
const close = async () => {
  await vite.close();
  api.close();
  process.exit(0);
};
process.on('SIGINT', close);
process.on('SIGTERM', close);
