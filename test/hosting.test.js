import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../api/queue.js';

const key = 'a'.repeat(64);
const register = { method: 'POST', view: 'desk', body: { name: 'Mira', mobile: '2025550123' } };
const list = { view: 'desk', method: 'GET' };

test('browser-backed Vercel demo round-trips JSON and removes contact fields from display responses', async () => {
  const first = await run(register, key, null);
  assert.equal(first.storage, 'browser');
  const called = await run(
    {
      view: 'desk',
      method: 'PATCH',
      id: first.rows[0].id,
      body: { status: 'Called' },
      records: first.records,
    },
    key,
    null
  );
  const display = await run(
    { view: 'display', method: 'GET', records: called.records },
    first.room,
    null
  );
  assert.equal(display.current.name, 'Mira');
  assert.doesNotMatch(JSON.stringify(display), /mobile|2025550123/);
  await assert.rejects(run({ ...register, view: 'display' }, first.room, null), { status: 400 });
});

test('private storage isolates queues and keeps display keys read-only for the original queue', async () => {
  const files = new Map();
  const fake = {
    read: async (path) => files.get(path) || { records: [] },
    write: async (path, records, etag) => {
      assert.equal(etag, files.get(path)?.etag);
      files.set(path, { records, etag: 'revision-' + records.length });
    },
  };
  const result = await run(register, key, fake);
  assert.equal(result.storage, 'blob');
  assert.equal(result.records, undefined);
  assert.deepEqual((await run(list, result.room, fake)).rows, []);
  assert.deepEqual((await run(list, 'b'.repeat(64), fake)).rows, []);
  await run(register, key, fake);
  assert.deepEqual((await run({ view: 'display', method: 'GET' }, result.room, fake)).waiting, [1, 2]);
  assert.equal((await run(list, key, fake)).rows.length, 2);
});
