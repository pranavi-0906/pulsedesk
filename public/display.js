import { $, ticket, connect } from './common.js';

$('#fullscreen').hidden = !document.fullscreenEnabled;
$('#fullscreen').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
document.onfullscreenchange = () => {
  $('#fullscreen').setAttribute(
    'aria-label',
    document.fullscreenElement ? 'Exit full screen' : 'Enter full screen'
  );
};

connect('display', ({ current, waiting, completed }) => {
  $('#label').textContent = current ? 'Now serving' : 'Waiting room';
  $('#ticket').textContent = current ? ticket(current.tokenNumber) : '—';
  $('#name').textContent = current?.name ?? 'No active call';
  $('#instruction').textContent = current
    ? 'Please proceed to the consultation room'
    : 'Please wait for your number to be called';
  $('#none').hidden = !!waiting.length;
  $('#upcoming').replaceChildren(
    ...waiting.slice(0, 4).map((number) => {
      const li = document.createElement('li');
      li.textContent = ticket(number);
      return li;
    })
  );
  $('.last').hidden = !completed;
  $('#last').textContent = completed ? 'Completed · ' + ticket(completed.tokenNumber) : '';
});
