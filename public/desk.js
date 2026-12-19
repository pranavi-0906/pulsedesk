import { $, icon, ticket, time, connect, change } from './common.js';

let rows = [],
  filter = 'All',
  active,
  next,
  selected,
  editing;
let busy = false,
  timer;
const form = $('#form');
const search = $('#search');
const download = $('#download');

// Export the full queue, independent of the current search and status filter.
download.onclick = () => {
  const appointments = rows.map(
    ({ tokenNumber, name, mobile, status, createdAt, calledAt, completedAt }) => ({
      appointmentNumber: ticket(tokenNumber),
      name,
      mobile,
      status,
      createdAt,
      calledAt: calledAt ?? null,
      completedAt: completedAt ?? null,
    })
  );
  const file = new Blob([JSON.stringify(appointments, null, 2) + '\n'], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = 'appointments.json';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};

function toast(message) {
  clearTimeout(timer);
  $('#toast').textContent = message;
  $('#toast').hidden = false;
  timer = setTimeout(() => {
    $('#toast').hidden = true;
  }, 3600);
}

async function save(method, row, body, message) {
  if (busy) return;
  busy = true;
  download.disabled = true;
  $('#save').disabled = true;
  try {
    const response = await change(method, row?.id, body);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    $('#editor').close();
    if (method === 'POST') {
      search.value = '';
      selectFilter('All');
      toast(ticket(data.tokenNumber) + ' · ' + data.name + ' registered');
    } else toast(message);
  } catch (err) {
    const error =
      err instanceof TypeError ? 'Connection lost. Check the queue before retrying.' : err.message;
    if ($('#editor').open) $('.error').textContent = error;
    else toast(error);
  } finally {
    busy = false;
    download.disabled = !rows.length;
    $('#save').disabled = false;
  }
}

function ask(title, question, label, accept) {
  $('#confirm-title').textContent = title;
  $('#question').textContent = question;
  $('#accept').textContent = label;
  $('#accept').onclick = () => {
    $('#confirm').close();
    accept();
  };
  $('#confirm').showModal();
}

function call(row) {
  if (!row) return;
  const body = { status: 'Called', previousId: active?.id };
  const run = () => save('PATCH', row, body, 'Called ' + ticket(row.tokenNumber));
  if (active && active.id !== row.id) {
    ask(
      'Call ' + ticket(row.tokenNumber) + '?',
      'This will complete ' + ticket(active.tokenNumber) + ' and call ' + row.name + '.',
      'Complete & call',
      run
    );
  } else run();
}

function openForm(row) {
  editing = row;
  form.elements.name.value = row?.name ?? '';
  form.elements.mobile.value = row?.mobile ?? '';
  $('#form-title').textContent = row ? 'Edit ' + ticket(row.tokenNumber) : 'Register patient';
  $('#save').textContent = row ? 'Save changes' : 'Register patient';
  $('.error').textContent = '';
  $('#editor').showModal();
}
form.onsubmit = (event) => {
  event.preventDefault();
  save(editing ? 'PATCH' : 'POST', editing, Object.fromEntries(new FormData(form)), 'Patient updated');
};
$('#register').onclick = () => openForm();
$('#next').onclick = () => call(next);
$('#complete').onclick = () => save('PATCH', active, { status: 'Completed' }, 'Appointment completed');
$('#recall').onclick = () => call(active);
document
  .querySelectorAll('[data-close]')
  .forEach((btn) => (btn.onclick = () => btn.closest('dialog').close()));

function options(row) {
  selected = row;
  $('#details').textContent = ticket(row.tokenNumber) + ' · ' + row.name;
  $('#remove').hidden = row.status === 'Called';
  $('#return').hidden = row.status === 'Waiting';
  $('#options').showModal();
}
$('#edit').onclick = () => {
  $('#options').close();
  openForm(selected);
};
$('#return').onclick = () => {
  $('#options').close();
  save('PATCH', selected, { status: 'Waiting' }, 'Returned to waiting');
};
$('#remove').onclick = () => {
  $('#options').close();
  ask(
    'Remove ' + ticket(selected.tokenNumber) + '?',
    'This permanently removes the appointment for ' + selected.name + '.',
    'Remove',
    () => save('DELETE', selected, undefined, 'Appointment removed')
  );
};

function element(tag, value, style) {
  const el = document.createElement(tag);
  el.textContent = value;
  if (style) el.className = style;
  return el;
}

function renderRow(row) {
  const tr = document.createElement('tr');
  const token = ticket(row.tokenNumber);
  const person = tr.insertCell();
  person.className = 'number';
  person.textContent = token;
  const name = tr.insertCell();
  name.className = 'person';
  const words = row.name.split(' ');
  const initials = words
    .map((word) => Array.from(word)[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const avatar = element('span', initials, 'avatar color' + (row.tokenNumber % 5));
  avatar.setAttribute('aria-hidden', 'true');
  const wrap = element('div', '', 'identity');
  wrap.append(avatar, element('span', row.name));
  name.append(wrap);
  tr.insertCell().textContent = row.mobile;
  const registered = new Date(row.createdAt);
  tr.insertCell().textContent =
    registered.toDateString() === new Date().toDateString()
      ? time(registered)
      : registered.toLocaleDateString();
  tr.insertCell().append(element('span', row.status, 'badge ' + row.status));
  const actions = element('div', '', 'actions');
  if (row.status !== 'Completed') {
    const waiting = row.status === 'Waiting';
    const button = element('button', waiting ? 'Call' : 'Call again', 'call');
    button.prepend(icon('speaker'));
    button.onclick = () => call(row);
    actions.append(button);
  }
  const more = element('button', '', 'more-button');
  more.setAttribute('aria-label', 'Options for ' + token);
  more.append(icon('more'));
  more.onclick = () => options(row);
  actions.append(more);
  tr.insertCell().append(actions);
  return tr;
}

function renderTable() {
  const term = search.value.trim().toLowerCase();
  const order = { Called: 0, Waiting: 1, Completed: 2 };
  const matches = rows.filter(
    (row) =>
      (filter === 'All' || filter === row.status) &&
      [row.name, row.mobile, row.mobile.replace(/\D/g, ''), ticket(row.tokenNumber)].some((text) =>
        text.toLowerCase().includes(term)
      )
  );
  matches.sort((a, b) => order[a.status] - order[b.status]);
  $('#rows').replaceChildren(...matches.map(renderRow));
  $('#empty').hidden = !!matches.length;
  $('#empty-title').textContent = rows.length ? 'No matching appointments' : 'Your queue is empty';
  $('#empty-copy').textContent = rows.length
    ? 'Try another name, number or filter.'
    : 'Use Register patient to add the first appointment.';
}

function selectFilter(value) {
  filter = value;
  document
    .querySelectorAll('[data-filter]')
    .forEach((button) => button.setAttribute('aria-pressed', button.dataset.filter === value));
  renderTable();
}
document
  .querySelectorAll('[data-filter]')
  .forEach((button) => (button.onclick = () => selectFilter(button.dataset.filter)));
search.oninput = renderTable;

connect('desk', (data) => {
  rows = data.rows;
  download.disabled = busy || !rows.length;
  active = rows.find((row) => row.status === 'Called');
  const waiting = rows.filter((row) => row.status === 'Waiting');
  next = waiting[0];
  $('#count').textContent = rows.length;
  $('#waiting').textContent = waiting.length;
  $('#completed').textContent = rows.filter((row) => row.status === 'Completed').length;
  $('#next').disabled = !next;
  $('#next-token').textContent = next ? ticket(next.tokenNumber) : '';
  $('#token').textContent = active ? ticket(active.tokenNumber) : '—';
  $('#patient').textContent = active?.name ?? 'No active call';
  $('#active').hidden = !active;
  $('#hint').hidden = !!active;
  $('#hint').textContent = next
    ? 'Call the next patient when you’re ready.'
    : 'Register a patient to start the queue.';
  renderTable();
});
