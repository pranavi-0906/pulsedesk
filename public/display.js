import { $, icon, ticket, connect } from './common.js';

const soundButton = $('#sound');
const hint = $('#audio-hint');
let audio,
  sound = true,
  ready = false,
  lastCall;

function chime() {
  // A suspended context would replay every missed chime at the first interaction.
  if (!sound || audio?.state !== 'running') return;
  for (const [offset, frequency] of [
    [0, 660],
    [0.22, 880],
  ]) {
    const oscillator = audio.createOscillator();
    const volume = audio.createGain();
    const start = audio.currentTime + offset;
    oscillator.frequency.value = frequency;
    volume.gain.setValueAtTime(0, start);
    volume.gain.linearRampToValueAtTime(0.16, start + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.85);
    oscillator.connect(volume).connect(audio.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.9);
  }
}

function updateHint() {
  hint.hidden = !sound || audio.state === 'running';
}

function resumeAudio() {
  if (sound && audio.state !== 'running') audio.resume().catch(updateHint);
}

try {
  audio = new AudioContext();
  audio.onstatechange = updateHint;
  updateHint();
  // Some browsers leave resume() pending until the user interacts with the display.
  // Never wait for it before connecting the queue.
  resumeAudio();
  document.addEventListener('click', resumeAudio);
  document.addEventListener('keydown', resumeAudio);
  soundButton.onclick = () => {
    sound = !sound;
    soundButton.setAttribute('aria-pressed', sound);
    soundButton.title = sound ? 'Mute notifications' : 'Unmute notifications';
    soundButton.replaceChildren(icon(sound ? 'speaker' : 'mute'), sound ? 'Sound on' : 'Sound off');
    updateHint();
  };
} catch {
  sound = false;
  hint.hidden = true;
  soundButton.disabled = true;
  soundButton.setAttribute('aria-pressed', 'false');
  soundButton.title = soundButton.textContent = 'Sound unavailable';
}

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
  if (ready && current && current.callId !== lastCall) chime();
  lastCall = current?.callId;
  ready = true;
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
