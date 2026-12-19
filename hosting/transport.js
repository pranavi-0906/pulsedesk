const recordKey = 'pulse.demo.v1';
const live = document.querySelector('.live');
const channel = new BroadcastChannel('pulse-sync');
let key,
  view,
  render,
  storage,
  room,
  timer,
  refreshId = 0;
const notice = document.createElement('p');
notice.className = 'demo-note';
document.querySelector('header').after(notice);

function staffKey() {
  let value = localStorage.getItem('pulse.key');
  if (!value) {
    value = Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
      n.toString(16).padStart(2, '0')
    ).join('');
    localStorage.setItem('pulse.key', value);
  }
  return value;
}

async function request(method, id, body) {
  const records = storage === 'blob' ? undefined : JSON.parse(localStorage.getItem(recordKey) || '[]');
  const response = await fetch('/api/queue', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Queue-Key': key },
    body: JSON.stringify({ method, id, body, view, records }),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Queue temporarily unavailable.');
  return data;
}

function show(data) {
  storage = data.storage;
  const local = storage === 'browser';
  if (view === 'desk') {
    room = data.room;
    document.querySelector('nav a[target]').href = local ? '/display' : '/display#' + room;
    notice.textContent = local
      ? 'Demo · Use fictional details. This queue is saved in this browser only.'
      : 'Demo · Use fictional details. Open Waiting room to share a display-only link.';
  } else {
    notice.hidden = !local;
    notice.textContent = 'Demo · Open the queue and display in the same browser.';
  }
  live.classList.add('online');
  live.textContent = 'Live';
  render(data);
}

async function refresh() {
  clearTimeout(timer);
  const seq = ++refreshId;
  try {
    const data = await request('GET');
    if (seq !== refreshId) return;
    show(data);
    if (storage === 'blob' && view === 'display' && !document.hidden) timer = setTimeout(refresh, 3000);
  } catch {
    if (seq !== refreshId) return;
    live.classList.remove('online');
    live.textContent = 'Reconnecting';
    timer = setTimeout(refresh, 5000);
  }
}

export async function connect(target, listener) {
  view = target;
  render = listener;
  const fragment = location.hash.slice(1);
  try {
    if (view === 'desk') {
      key = staffKey();
    } else {
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(staffKey()));
      key = /^[a-f0-9]{64}$/.test(fragment)
        ? fragment
        : Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('');
      room = key;
    }
    channel.onmessage = ({ data }) => {
      if (data === room) refresh();
    };
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refresh();
    });
    await refresh();
  } catch {
    live.textContent = 'Offline';
    notice.textContent = 'Allow site storage to use this demo.';
  }
}

export async function change(method, id, body) {
  async function write() {
    try {
      const data = await request(method, id, body);
      if (data.storage === 'browser') localStorage.setItem(recordKey, JSON.stringify(data.records));
      refreshId++;
      show(data);
      channel.postMessage(room);
      return Response.json(method === 'POST' ? data.rows.at(-1) : { ok: true });
    } catch (error) {
      refresh();
      return Response.json({ error: error.message }, { status: 409 });
    }
  }
  return navigator.locks ? navigator.locks.request('pulse-write', write) : write();
}
