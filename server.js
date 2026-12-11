import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import { bindAddress } from './lib/bind.js';
import { createRegistry, RoomError } from './lib/rooms.js';

const port = Number(process.env.SPARK_BUOY_PORT ?? '8080');
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('SPARK_BUOY_PORT must be an integer from 1024 to 65535.');
const address = bindAddress(process.env.SPARK_BUOY_LAN_ADDRESS);
if (address !== '127.0.0.1' && !Object.values(networkInterfaces()).flat().some(entry => entry?.family === 'IPv4' && entry.address === address)) {
  throw new Error('SPARK_BUOY_LAN_ADDRESS must be assigned to a local IPv4 interface.');
}
const hostname = address + ':' + port;
const origin = 'http://' + hostname;
const registry = createRegistry();
const types = new Map([
  ['index.html', 'text/html; charset=utf-8'],
  ['style.css', 'text/css; charset=utf-8'],
  ...['app.js', 'game.js', 'rollback.js', 'transport.js', 'draw.js'].map(name => [name, 'text/javascript; charset=utf-8']),
]);
const files = new Map();
for (const [name, type] of types) {
  files.set('/' + name, { type, bytes: await readFile(new URL('./public/' + name, import.meta.url)) });
}
files.set('/', files.get('/index.html'));

function reply(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(data));
}

async function body(request) {
  const limit = 16 * 1024;
  if (Number(request.headers['content-length']) > limit) throw new RoomError(413, 'Request exceeds the input limit.');
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.byteLength;
    if (size > limit) throw new RoomError(413, 'Request exceeds the input limit.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new RoomError(400, 'Invalid JSON request.'); }
}

async function route(request, response) {
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('Referrer-Policy', 'no-referrer');
  if (request.headers.host !== hostname) return reply(response, 421, { error: 'Open ' + origin + ' on this machine.' });

  const path = request.url?.split('?')[0] ?? '/';
  if (request.method === 'GET' || request.method === 'HEAD') {
    const file = files.get(path);
    if (!file) return reply(response, 404, { error: 'Page missing.' });
    response.writeHead(200, { 'Content-Type': file.type, 'Content-Length': file.bytes.length });
    response.end(request.method === 'HEAD' ? undefined : file.bytes);
    return;
  }
  if (request.method !== 'POST') return reply(response, 405, { error: 'Unsupported request method.' });
  if (request.headers.origin !== origin || request.headers['x-spark-client'] !== 'local') {
    return reply(response, 403, { error: 'Room actions require the exact game origin.' });
  }
  if (path === '/api/rooms') {
    return reply(response, 201, registry.create((await body(request))?.profile));
  }
  const match = /^\/api\/rooms\/([A-HJ-NP-Z2-9]{6})\/(join|exchange|leave)$/.exec(path);
  if (match) {
    const [, code, action] = match;
    if (action === 'join') return reply(response, 200, registry.join(code));
    const token = /^Bearer ([A-Za-z0-9_-]{32})$/.exec(request.headers.authorization ?? '')?.[1];
    if (action === 'leave') return reply(response, 200, registry.leave(code, token));
    return reply(response, 200, registry.exchange(code, token, await body(request)));
  }
  return reply(response, 404, { error: 'Room endpoint missing.' });
}

const server = createServer({ requestTimeout: 5000, headersTimeout: 5000, keepAliveTimeout: 3000, maxHeaderSize: 4096 }, (request, response) => {
  route(request, response).catch(error => {
    if (response.headersSent || response.destroyed) return response.destroy();
    if (error instanceof RoomError) return reply(response, error.status, { error: error.message });
    console.error('Spark Buoy error:', error.code ?? error.name);
    return reply(response, 500, { error: 'The relay could not handle this update.' });
  });
});
server.maxConnections = 48;
server.listen(port, address, () => console.log('Spark Buoy: ' + origin));
