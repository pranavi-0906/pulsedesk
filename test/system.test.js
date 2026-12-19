import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import WebSocket from 'ws';
import { createApp } from '../server.js';

import { makeAccount } from '../auth.js';
const config = makeAccount('staff', 'test-only');
async function setup(t) {
  const dir = await mkdtemp(join(tmpdir(), 'pulse-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  async function start() {
    const app = await createApp(dir, config);
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    const url = 'http://127.0.0.1:' + app.address().port;
    const login = await fetch(url + '/api/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'login', username: 'staff', password: 'test-only' }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const screens = [];
    t.after(() => {
      screens.forEach((screen) => screen.terminate());
      app.close();
    });
    async function request(method = 'GET', data, id, expected = 200) {
      const res = await fetch(url + '/api/appointments' + (id ? '/' + id : ''), {
        method,
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(data),
      });
      const body = await res.json();
      assert.equal(res.status, expected, JSON.stringify(body));
      return body;
    }
    function screen() {
      const socket = new WebSocket(url.replace('http:', 'ws:') + '/live/display', {
        headers: { cookie },
      });
      screens.push(socket);
      return async () => JSON.parse((await once(socket, 'message'))[0]);
    }
    const register = (name) => request('POST', { name, mobile: '+1 202 555 0123' }, null, 201);
    return { request, register, screen, url, app };
  }
  return { ...(await start()), start, dir };
}

test('concurrent registrations get unique, consecutive numbers and persist across restart', async (t) => {
  const { request, register, start, dir, app } = await setup(t);
  await Promise.all(Array.from({ length: 12 }, (_, i) => register('Patient ' + i)));
  const rows = await request();
  assert.deepEqual(
    rows.map((r) => r.tokenNumber),
    Array.from({ length: 12 }, (_, i) => i + 1)
  );
  assert.equal(new Set(rows.map((r) => r.id)).size, 12);
  await request('PATCH', { status: 'Called' }, rows[3].id);
  const saved = JSON.parse(await readFile(join(dir, 'appointments.json'), 'utf8'));
  assert.equal(saved[3].status, 'Called');
  await new Promise((resolve) => app.close(resolve));
  const restarted = await start();
  assert.deepEqual(await restarted.request(), saved);
  assert.equal((await restarted.screen()()).current.tokenNumber, 4);
});

test('invalid input, unknown IDs, status rules and private files', async (t) => {
  const { url, register, request } = await setup(t);
  for (const body of [{ name: ' ', mobile: '1234567890' }, { name: 'Ana', mobile: '12xx' }, null]) {
    await request('POST', body, null, 400);
  }
  assert.deepEqual(await request(), []);
  const a = await register('  Li   Wei ');
  assert.equal(a.name, 'Li Wei');
  assert.equal(a.status, 'Waiting');
  await request('PATCH', { status: 'Completed' }, a.id, 409);
  await request('PATCH', { status: 'Unknown' }, a.id, 409);
  await request('DELETE', undefined, '1234', 404);
  assert.equal((await fetch(url + '/data/appointments.json')).status, 404);
  assert.equal((await fetch(url + '/api/appointments')).status, 401);
  assert.equal(
    (await fetch(url + '/api/appointments', { headers: { Origin: 'https://example.org' } })).status,
    403
  );
});

test('edit and removal clear identifying data and reserve the old number', async (t) => {
  const { register, request, dir } = await setup(t);
  const a = await register('Lisa');
  await request('PATCH', { name: 'Lisa Ali', mobile: '1234567890' }, a.id);
  assert.equal((await request())[0].name, 'Lisa Ali');
  await request('DELETE', undefined, a.id);
  assert.deepEqual(await request(), []);
  assert.doesNotMatch(await readFile(join(dir, 'appointments.json'), 'utf8'), /Lisa|1234567890/);
  assert.equal((await register('Ben')).tokenNumber, 2);
});

test(
  'two displays receive calls, recalls and completion without contact details',
  { timeout: 8000 },
  async (t) => {
    const { register, screen, request } = await setup(t);
    const a = await register('Rita');
    const b = await register('Jo');
    const readers = [screen(), screen()];
    async function sync(action) {
      const messages = Promise.all(readers.map((read) => read()));
      if (action) await action();
      const [first, second] = await messages;
      assert.deepEqual(first, second);
      assert.doesNotMatch(JSON.stringify(first), /mobile|0123|Jo/);
      return first;
    }
    assert.deepEqual((await sync()).waiting, [1, 2]);
    const call = () => request('PATCH', { status: 'Called' }, a.id);
    const first = await sync(call);
    assert.equal(first.current.name, 'Rita');
    const recall = await sync(() => request('PATCH', { status: 'Called', previousId: a.id }, a.id));
    assert.notEqual(recall.current.callId, first.current.callId);
    const done = await sync(() => request('PATCH', { status: 'Completed' }, a.id));
    assert.equal(done.current, null);
    assert.deepEqual(done.completed, { tokenNumber: 1, status: 'Completed' });
    assert.deepEqual(done.waiting, [b.tokenNumber]);
  }
);

test('stale calls fail and a confirmed handoff leaves exactly one active visit', async (t) => {
  const { register, request } = await setup(t);
  const a = await register('Rita'),
    b = await register('Alex');
  await request('PATCH', { status: 'Called' }, a.id);
  await request('DELETE', undefined, a.id, 409);
  await request('PATCH', { status: 'Called' }, b.id, 409);
  await request('PATCH', { status: 'Called', previousId: a.id }, b.id);
  assert.deepEqual(
    (await request()).map((r) => r.status),
    ['Completed', 'Called']
  );
  for (const row of [a, b]) await request('PATCH', { status: 'Waiting' }, row.id);
  assert.deepEqual(
    (await request()).map((r) => r.status),
    ['Waiting', 'Waiting']
  );
});
