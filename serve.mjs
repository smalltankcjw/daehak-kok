import { createServer } from 'node:http';
import './build.mjs';

const { default: app } = await import('./dist/server/index.js');
const origin = 'http://127.0.0.1:4173';
createServer(async (request, response) => {
  try {
    const result = await app.fetch(new Request(origin + request.url, {method:request.method}));
    response.writeHead(result.status, Object.fromEntries(result.headers));
    response.end(Buffer.from(await result.arrayBuffer()));
  } catch {
    response.writeHead(500);
    response.end();
  }
}).listen(4173, '127.0.0.1', () => console.log(origin));
