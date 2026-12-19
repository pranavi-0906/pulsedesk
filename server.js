import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { forDisplay, openQueue, RequestError } from './queue.js';

const files = new Map([
  ['/', 'index.html'],
  ['/display', 'display.html'],
  ...[
    'app.css',
    'common.js',
    'transport.js',
    'desk.js',
    'display.js',
    'vendor/ws-bindings.js',
    'vendor/dm-sans.woff2',
    'mark.svg',
    'waves.svg',
  ].map((file) => ['/' + file, file]),
]);
const mime = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
};

async function parseBody(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json')
    throw new RequestError(415, 'Send JSON.');
  let text = '';
  req.setEncoding('utf8');
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 4096) throw new RequestError(413, 'Request too large.');
  }
  const body = JSON.parse(text);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
  return body;
}

function sameHost(req) {
  if (!req.headers.origin) return true;
  try {
    return new URL(req.headers.origin).host === req.headers.host;
  } catch {
    return false;
  }
}

export async function createApp(dataRoot = new URL('./data/', import.meta.url)) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  function send(client, rows) {
    if (client.readyState !== WebSocket.OPEN) return;
    const data = client.display ? forDisplay(rows) : { rows };
    client.send(JSON.stringify({ type: 'state', ...data }));
  }
  const queue = await openQueue(dataRoot, (rows) => {
    for (const client of sockets.clients) send(client, rows);
  });

  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'");
    function json(code, value) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(value));
    }
    try {
      if (req.method === 'GET' && files.has(path)) {
        const file = files.get(path);
        const content = await readFile(new URL('./public/' + file, import.meta.url));
        res.writeHead(200, { 'Content-Type': mime[file.split('.').pop()] });
        return res.end(content);
      }
      if (!sameHost(req)) throw new RequestError(403, 'Origin rejected.');
      if (req.method === 'GET' && path === '/api/display')
        return json(200, forDisplay(queue.snapshot()));
      const match = path.match(/^\/api\/appointments(?:\/([a-f0-9-]+))?$/);
      if (!match) throw new RequestError(404, 'Not found.');
      const id = match[1];
      if (!id && req.method === 'GET') return json(200, queue.snapshot());
      if (id ? !['PATCH', 'DELETE'].includes(req.method) : req.method !== 'POST')
        throw new RequestError(405, 'Unsupported method.');
      const body =
        req.method === 'DELETE'
          ? {}
          : await parseBody(req).catch((err) => {
              if (err instanceof RequestError) throw err;
              throw new RequestError(400, 'Invalid JSON.');
            });
      const rows = await queue.mutate(req.method, id, body);
      json(id ? 200 : 201, id ? { ok: true } : rows.at(-1));
    } catch (err) {
      if (err instanceof RequestError) return json(err.status, { error: err.message });
      console.error(err);
      json(500, { error: 'Unable to save. Check the server and data directory.' });
    }
  });

  server.on('upgrade', (req, socket, head) => {
    if (!sameHost(req) || !['/live/desk', '/live/display'].includes(req.url)) return socket.destroy();
    sockets.handleUpgrade(req, socket, head, (client) => {
      client.display = req.url === '/live/display';
      client.on('error', () => client.terminate());
      client.on('pong', () => {
        client.alive = true;
      });
      send(client, queue.snapshot());
    });
  });
  const heartbeat = setInterval(() => {
    for (const client of sockets.clients) {
      if (client.alive === false) client.terminate();
      else {
        client.alive = false;
        client.ping();
      }
    }
  }, 25000);
  heartbeat.unref();
  server.on('close', () => {
    clearInterval(heartbeat);
    sockets.close();
  });
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const app = await createApp(process.env.DATA_DIR);
  const port = Number(process.env.PORT || 3000);
  app.listen(port, process.env.HOST || '127.0.0.1', () =>
    console.log('PulseDesk on http://127.0.0.1:' + port)
  );
}
