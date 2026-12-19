import { bindWs } from './vendor/ws-bindings.js';
export function connect(view, render) {
  const live = document.querySelector('.live');
  const bindings = [
    { event: 'message', type: 'state', action: 'refresh' },
    { event: 'close', action: 'retry' },
  ];
  function start() {
    const url = new URL('/live/' + view, location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const protocol = view === 'display' && location.hash ? ['room-' + location.hash.slice(1)] : [];
    const socket = new WebSocket(url, protocol);
    bindWs(socket, bindings, {
      refresh(data) {
        live.textContent = 'Live';
        live.classList.add('online');
        render(data);
      },
      retry(event) {
        if (event.code === 4001) return location.reload();
        live.textContent = 'Reconnecting';
        live.classList.remove('online');
        setTimeout(start, 1600);
      },
    });
  }
  start();
}

export function change(method, id, body) {
  return fetch('/api/appointments' + (id ? '/' + id : ''), {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}
