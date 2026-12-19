import { account, authorize, checkRequest, queuePath } from '../auth.js';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { get, put, BlobPreconditionFailedError } from '@vercel/blob';
import { forDisplay, openQueue, RequestError } from '../queue.js';

const blobStore = {
  async read(path) {
    const response = await get(path, { access: 'private', useCache: false });
    if (!response) return { records: [] };
    return { records: await new Response(response.stream).json(), etag: response.blob.etag };
  },
  async write(path, records, etag) {
    try {
      await put(path, JSON.stringify(records), {
        access: 'private',
        contentType: 'application/json',
        addRandomSuffix: false,
        allowOverwrite: Boolean(etag),
        ...(etag ? { ifMatch: etag } : {}),
      });
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError || /already exists/i.test(error.message))
        throw new RequestError(409, 'Another tab changed this queue. Check the queue and retry.');
      throw error;
    }
  },
};

// A previous device queue is imported only after login and explicit confirmation.
// Use the old device secret to locate it. Never accept a client-supplied list of patients.
export async function importPrevious(input, store, path) {
  if (!/^[a-f0-9]{64}$/.test(input.legacyKey)) throw new RequestError(400, 'Invalid previous queue.');
  const previous = 'queues/' + createHash('sha256').update(input.legacyKey).digest('hex') + '.json';
  const { records: old } = await store.read(previous);
  const { records, etag } = await store.read(path);
  const known = new Set(records.map((r) => r.id));
  const missing = old.filter((r) => !r.deleted && !known.has(r.id));
  if (input.action === 'previous' || !missing.length) return { count: missing.length };
  if (records.length + missing.length > 500)
    throw new RequestError(409, 'Too many appointments to import.');
  let next = Math.max(0, ...records.map((r) => r.tokenNumber));
  for (const row of missing) {
    next = Math.max(next + 1, row.tokenNumber);
    const item = { ...row, tokenNumber: next };
    if (item.status === 'Called')
      Object.assign(item, { status: 'Waiting', callId: null, calledAt: null });
    records.push(item);
  }
  await store.write(path, records, etag);
  return { count: missing.length };
}

export async function run(input, path, store) {
  const { method, id, body, view } = input;
  const display = view === 'display';
  if (
    !['desk', 'display'].includes(view) ||
    !['GET', 'POST', 'PATCH', 'DELETE'].includes(method) ||
    (display && method !== 'GET') ||
    (['PATCH', 'DELETE'].includes(method) && typeof id !== 'string') ||
    (['POST', 'PATCH'].includes(method) && (!body || typeof body !== 'object'))
  )
    throw new RequestError(400, 'Invalid queue request.');
  const { records, etag } = await store.read(path);
  const rows = records.filter((r) => !r.deleted);
  if (display) return forDisplay(rows);
  if (method === 'GET') return { rows };
  if (method === 'POST' && records.length >= 500)
    throw new RequestError(400, 'This queue has reached 500 registrations.');

  // Every request gets an isolated copy. KeshavSoft handles the same JSON operations as locally.
  const dir = await mkdtemp(join(tmpdir(), 'pulsedesk-'));
  try {
    const file = join(dir, 'appointments.json');
    await writeFile(file, JSON.stringify(records));
    const queue = await openQueue(dir, () => {});
    const updated = await queue.mutate(method, id, body);
    const saved = JSON.parse(await readFile(file, 'utf8'));
    await store.write(path, saved, etag);
    return { rows: updated };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    checkRequest(req);
    const input = req.body;
    if (!input || typeof input !== 'object' || JSON.stringify(input).length > 4096)
      throw new RequestError(400, 'Invalid request.');
    const config = account();
    const identity = authorize(req, config, input.view, req.headers['x-queue-key']);
    if (!process.env.BLOB_READ_WRITE_TOKEN) throw new RequestError(503, 'Storage is not connected.');
    const path = queuePath(config);
    if (input.action) {
      if (
        identity.displayOnly ||
        input.view !== 'desk' ||
        !['previous', 'import'].includes(input.action)
      )
        throw new RequestError(403, 'Staff sign-in required.');
      return res.status(200).json(await importPrevious(input, blobStore, path));
    }
    const result = await run(input, path, blobStore);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    console.error('Queue operation failed:', error.name);
    res.status(503).json({ error: 'Queue storage is unavailable. Please try again.' });
  }
}
