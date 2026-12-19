import test from 'node:test';
import assert from 'node:assert/strict';
import { run, importPrevious } from '../api/queue.js';
import { makeAccount, authenticate, authorize, displayKey, queuePath, session } from '../auth.js';

const config = makeAccount('staff', 'test-only');
const path = queuePath(config);
const register = { method: 'POST', view: 'desk', body: { name: 'Mira', mobile: '2025550123' } };
const list = { view: 'desk', method: 'GET' };

function memoryStore() {
  const files = new Map();
  return {
    read: async (name) => structuredClone(files.get(name) || { records: [] }),
    write: async (name, records, etag) => {
      assert.equal(etag, files.get(name)?.etag);
      files.set(name, { records, etag: 'revision-' + records.length });
    },
  };
}

async function login(password = 'test-only') {
  const headers = {};
  const res = {
    setHeader: (key, value) => {
      headers[key] = value;
    },
  };
  const result = await authenticate(
    { headers: {} },
    res,
    { action: 'login', username: 'staff', password },
    config
  );
  assert.ok(result.signedIn);
  assert.match(headers['Set-Cookie'], /HttpOnly; SameSite=Strict; Secure/);
  return { headers: { cookie: headers['Set-Cookie'].split(';')[0] } };
}

test('two independent staff sessions share the same persisted appointments', async () => {
  const store = memoryStore();
  const a = await login(),
    b = await login();
  assert.notEqual(session(a, config).nonce, session(b, config).nonce);
  for (const req of [a, b]) assert.ok(authorize(req, config, 'desk'));
  await run(register, path, store);
  assert.equal((await run(list, path, store)).rows[0].name, 'Mira');
  const other = makeAccount('other', 'different');
  assert.equal(session(a, other), null);
  assert.deepEqual((await run(list, queuePath(other), store)).rows, []);
});
test('reject incorrect login and tampered cookies, keep room link read-only', async () => {
  await assert.rejects(login('wrong'), { status: 401 });
  const req = await login();
  req.headers.cookie += 'a';
  assert.throws(() => authorize(req, config, 'desk'), { status: 401 });
  const key = displayKey(config);
  assert.throws(() => authorize(req, config, 'desk', key), { status: 401 });
  assert.ok(authorize(req, config, 'display', key).displayOnly);
  const store = memoryStore();
  const { rows } = await run(register, path, store);
  await run({ method: 'PATCH', view: 'desk', id: rows[0].id, body: { status: 'Called' } }, path, store);
  const display = await run({ view: 'display', method: 'GET' }, path, store);
  assert.equal(display.current.name, 'Mira');
  assert.doesNotMatch(JSON.stringify(display), /mobile|2025550123/);
  await assert.rejects(run({ ...register, view: 'display' }, path, store), { status: 400 });
});
test('legacy import is explicit, skips removed records and avoids duplicate tokens or calls', async () => {
  const store = memoryStore();
  await run(register, path, store);
  const old = [
    { id: 'second', name: 'Ana', status: 'Called', tokenNumber: 1 },
    { id: 'third', deleted: true, tokenNumber: 2 },
  ];
  const read = store.read;
  store.read = async (name) => (name.startsWith('queues/') ? { records: old } : read(name));
  const input = { action: 'previous', legacyKey: 'a'.repeat(64) };
  assert.equal((await importPrevious(input, store, path)).count, 1);
  assert.equal((await read(path)).records.length, 1);
  input.action = 'import';
  assert.equal((await importPrevious(input, store, path)).count, 1);
  assert.equal((await importPrevious(input, store, path)).count, 0);
  assert.deepEqual(
    (await read(path)).records.map((r) => [r.status, r.tokenNumber]),
    [
      ['Waiting', 1],
      ['Waiting', 2],
    ]
  );
});
