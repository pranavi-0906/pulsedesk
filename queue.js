import { randomUUID } from 'node:crypto';
import JsonFileStore from 'json-file-operations-store';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function patient({ name, mobile }) {
  name = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  mobile = typeof mobile === 'string' ? mobile.trim() : '';
  if (!/\p{L}/u.test(name) || name.length > 80 || /[\x00-\x1f]/.test(name))
    throw new RequestError(400, 'Enter a patient name of up to 80 characters.');
  if (!/^\+?[\d ()-]{7,25}$/.test(mobile) || !/^\d{7,15}$/.test(mobile.replace(/\D/g, '')))
    throw new RequestError(400, 'Enter a mobile number with 7 to 15 digits.');
  return { name, mobile };
}

export function forDisplay(rows) {
  const current = rows.find((row) => row.status === 'Called');
  const last = rows
    .filter((row) => row.status === 'Completed')
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt))[0];
  const waiting = rows.filter((row) => row.status === 'Waiting');
  return {
    current: current
      ? {
          name: current.name,
          tokenNumber: current.tokenNumber,
          status: current.status,
          callId: current.callId,
        }
      : null,
    completed: last ? { tokenNumber: last.tokenNumber, status: last.status } : null,
    waiting: waiting.map((row) => row.tokenNumber),
  };
}

export async function openQueue(dataRoot, publish) {
  const store = new JsonFileStore({ dataRoot }).resource('appointments');
  const read = async () => (await store.readAll()).filter((row) => !row.deleted);
  let rows = await read();
  let tail = Promise.resolve();

  async function change(method, id, body) {
    if (method === 'POST') {
      // Supply our own ID. Two fast registrations may share a millisecond.
      await store.appendWithTSToken({ ...patient(body), id: randomUUID(), status: 'Waiting' });
      return;
    }
    const row = rows.find((item) => item.id === id);
    if (!row) throw new RequestError(404, 'Appointment no longer exists.');
    if (method === 'DELETE') {
      if (row.status === 'Called') throw new RequestError(409, 'Finish this call before removing it.');
      // Erase patient data but reserve the issued number, even for the last record.
      await store.replaceById(id, { tokenNumber: row.tokenNumber, deleted: true });
      return;
    }
    if (body.status === undefined) {
      await store.updateById(id, patient(body));
      return;
    }

    const active = rows.find((item) => item.status === 'Called');
    const done = { status: 'Completed', completedAt: new Date().toISOString() };
    if (body.status === 'Called' && row.status !== 'Completed') {
      if ((active?.id ?? null) !== (body.previousId ?? null))
        throw new RequestError(409, 'The current call changed. Check the queue and try again.');
      const changes = { status: 'Called', callId: randomUUID(), calledAt: new Date().toISOString() };
      if (active && active.id !== id) {
        await store.updateMany([
          { id: active.id, changes: done },
          { id, changes },
        ]);
      } else {
        await store.updateById(id, changes);
      }
    } else if (body.status === 'Completed' && row.status === 'Called') {
      await store.updateById(id, done);
    } else if (body.status === 'Waiting' && row.status !== 'Waiting') {
      await store.updateById(id, { status: 'Waiting', completedAt: null, callId: null, calledAt: null });
    } else {
      throw new RequestError(409, 'That status change is unavailable. Check the queue.');
    }
  }

  return {
    snapshot: () => rows,
    mutate(method, id, body) {
      // Serialize validation, the library write, the re-read and both broadcasts.
      const result = tail.then(async () => {
        await change(method, id, body);
        rows = await read();
        publish(rows);
        return rows;
      });
      tail = result.catch(() => {});
      return result;
    },
  };
}
