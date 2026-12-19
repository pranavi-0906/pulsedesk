export const $ = (selector) => document.querySelector(selector);
export const ticket = (number) => 'A' + String(number).padStart(3, '0');

const paths = {
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  screen: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 18v3M8 21h8',
  external: 'M6 18 18 6M7 6h11v11',
  plus: 'M5 12h14M12 5v14',
  clock: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2',
  checked: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 12l3 3 5-6',
  check: 'M4 12l5 5L20 6',
  calendar: 'M3 7q0-2 2-2h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2ZM7 3v4M17 3v4M3 10h18',
  radio:
    'M5 5a10 10 0 0 0 0 14M19 5a10 10 0 0 1 0 14M8 8a6 6 0 0 0 0 8M16 8a6 6 0 0 1 0 8M14 12a2 2 0 1 0-4 0 2 2 0 1 0 4 0',
  speaker: 'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  mute: 'M3 9h4l5-5v16l-5-5H3ZM16 10l5 5M21 10l-5 5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
  search: 'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 1 1 15 0M16 16l5 5',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  edit: 'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1ZM14 6l4 4',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 0 1 0 12h-3',
  trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
  expand: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6',
};

export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', name === 'search' ? 'magnifier' : name);
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[name]);
  svg.append(path);
  return svg;
}

document.querySelectorAll('[data-icon]').forEach((el) => el.replaceWith(icon(el.dataset.icon)));
export const time = (date) => date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
function tick() {
  const now = new Date();
  $('#date').textContent = now.toLocaleDateString('en-US', { dateStyle: 'full' });
  if ($('#time')) $('#time').textContent = time(now);
}
tick();
setInterval(tick, 1000);

import { bindWs } from './vendor/ws-bindings.js';
export function connect(view, render) {
  const live = $('.live');
  const bindings = [
    { event: 'message', type: 'state', action: 'refresh' },
    { event: 'close', action: 'retry' },
  ];
  function start() {
    const url = new URL('/live/' + view, location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    bindWs(socket, bindings, {
      refresh(data) {
        live.textContent = 'Live';
        live.classList.add('online');
        render(data);
      },
      retry() {
        live.textContent = 'Reconnecting';
        live.classList.remove('online');
        setTimeout(start, 1600);
      },
    });
  }
  start();
}
