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

// The display receives only a derived read key. It cannot use it to edit the staff queue.
export async function run(input, key, store) {
  if (!/^[a-f0-9]{64}$/.test(key)) throw new RequestError(400, 'Missing queue key.');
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

  const room = display ? key : createHash('sha256').update(key).digest('hex');
  const path = 'queues/' + room + '.json';
  // A deployment without a connected store uses browser persistence for the demo.
  const { records, etag } = store ? await store.read(path) : { records: input.records ?? [] };
  if (!Array.isArray(records) || records.some((r) => !r || typeof r !== 'object'))
    throw new RequestError(400, 'Invalid queue.');
  const rows = records.filter((r) => !r.deleted);
  const storage = store ? 'blob' : 'browser';
  if (display) return { ...forDisplay(rows), storage };
  if (method === 'GET') return { rows, storage, room };
  if (method === 'POST' && records.length >= 500)
    throw new RequestError(400, 'This demo queue has reached 500 registrations.');

  // Every request gets an isolated copy. KeshavSoft handles the same JSON operations as locally.
  const dir = await mkdtemp(join(tmpdir(), 'pulsedesk-'));
  try {
    const file = join(dir, 'appointments.json');
    await writeFile(file, JSON.stringify(records));
    const queue = await openQueue(dir, () => {});
    const updated = await queue.mutate(method, id, body);
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (store) await store.write(path, saved, etag);
    return { rows: updated, storage, room, ...(store ? {} : { records: saved }) };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
      throw new RequestError(400, 'Send a JSON request.');
    const input = req.body;
    if (!input || typeof input !== 'object' || JSON.stringify(input).length > 512000)
      throw new RequestError(400, 'Invalid request.');
    const store = process.env.BLOB_READ_WRITE_TOKEN ? blobStore : null;
    const result = await run(input, req.headers['x-queue-key'] ?? '', store);
    res.status(200).json(result);
  } catch (error) {
    if (error instanceof RequestError) return res.status(error.status).json({ error: error.message });
    console.error('Queue operation failed:', error.name);
    res.status(503).json({ error: 'Queue storage is unavailable. Please try again.' });
  }
}
