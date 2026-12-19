const live = document.querySelector('.live');
const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pulse-sync') : null;
let view,
  render,
  timer,
  previous,
  writing = false,
  generation = 0;

async function request(input) {
  const headers = { 'Content-Type': 'application/json' };
  if (view === 'display' && location.hash) headers['X-Queue-Key'] = location.hash.slice(1);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch('/api/queue', {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...input, view }),
      signal: controller.signal,
    });
    const data = await response.json();
    if (response.status === 401) {
      if (view === 'display' && location.hash) location.replace('/display');
      else location.reload();
    }
    if (!response.ok) throw new Error(data.error || 'Queue unavailable.');
    return data;
  } finally {
    clearTimeout(timeout);
  }
}

function show(data) {
  live.classList.add('online');
  live.textContent = 'Live';
  const snapshot = JSON.stringify(data);
  if (snapshot === previous) return;
  previous = snapshot;
  render(data);
}

function schedule(delay = 2500) {
  clearTimeout(timer);
  if (!document.hidden) timer = setTimeout(refresh, delay);
}

async function refresh() {
  if (writing || document.hidden) return;
  const seq = ++generation;
  try {
    const data = await request({ method: 'GET' });
    if (seq !== generation) return;
    show(data);
    schedule();
  } catch {
    if (seq !== generation) return;
    live.classList.remove('online');
    live.textContent = 'Reconnecting';
    schedule(5000);
  }
}

async function offerImport() {
  try {
    const legacyKey = localStorage.getItem('pulse.key');
    if (!legacyKey) return;
    const { count } = await request({ action: 'previous', legacyKey });
    if (!count) return;
    const panel = document.querySelector('#previous');
    panel.hidden = false;
    panel.querySelector('span').textContent = 'Previous appointments on this browser · ' + count;
    const button = panel.querySelector('button');
    button.onclick = async () => {
      if (
        !confirm(
          'Copy these appointments into the shared staff queue? Previously called patients will return to waiting.'
        )
      )
        return;
      button.disabled = true;
      try {
        await request({ action: 'import', legacyKey });
        panel.hidden = true;
        channel?.postMessage('refresh');
        refresh();
      } catch (error) {
        button.disabled = false;
        panel.querySelector('span').textContent = error.message;
      }
    };
  } catch {
    /* A new device has no previous records to import. */
  }
}

export function connect(target, listener) {
  view = target;
  render = listener;
  if (channel) channel.onmessage = refresh;
  document.addEventListener('visibilitychange', refresh);
  window.addEventListener('online', refresh);
  window.addEventListener('pageshow', refresh);
  refresh();
  if (view === 'desk') offerImport();
}

export async function change(method, id, body) {
  generation++;
  writing = true;
  try {
    const data = await request({ method, id, body });
    show(data);
    channel?.postMessage('refresh');
    return Response.json(method === 'POST' ? data.rows.at(-1) : { ok: true });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 409 });
  } finally {
    writing = false;
    schedule();
  }
}
