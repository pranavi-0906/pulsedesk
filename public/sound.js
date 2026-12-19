// Keep a single media element for mobile browsers that grant permission per element.
export function initSound(icon) {
  const button = document.querySelector('#sound');
  const test = document.querySelector('#test-sound');
  const hint = document.querySelector('#audio-hint');
  const media = new Audio('/chime.wav');
  media.preload = 'auto';
  media.setAttribute('playsinline', '');
  let enabled = true;
  let unlocked = false;
  let context;
  let buffer;
  let source;
  let attempt = 0;
  const AudioEngine = window.AudioContext || window.webkitAudioContext;

  function showStatus() {
    hint.hidden = !enabled || unlocked || context?.state === 'running';
  }

  function prepare() {
    if (!enabled) return;
    try {
      if ('audioSession' in navigator) navigator.audioSession.type = 'playback';
    } catch {
      /* Browsers may reserve the audio session. */
    }
    if (context && context.state !== 'running') context.resume().catch(showStatus);
  }

  try {
    context = new AudioEngine();
    context.onstatechange = showStatus;
    fetch('/chime.wav')
      .then((r) => r.arrayBuffer())
      .then((bytes) => context.decodeAudioData(bytes))
      .then((decoded) => {
        buffer = decoded;
      })
      .catch(() => {});
  } catch {
    /* HTML audio still works without Web Audio. */
  }

  // Prime playback synchronously inside the first mobile touch or sign-in gesture.
  // The track begins with a short silent lead-in and is paused before the notes.
  function unlock() {
    if (!enabled) return;
    prepare();
    if (unlocked || !media.paused) return;
    const id = ++attempt;
    media
      .play()
      .then(() => {
        if (id !== attempt) return;
        media.pause();
        media.currentTime = 0;
        unlocked = true;
        showStatus();
      })
      .catch(showStatus);
  }

  function stop() {
    attempt++;
    media.pause();
    if (source) {
      source.stop();
      source = null;
    }
  }

  async function chime() {
    if (!enabled) return;
    prepare();
    stop();
    const id = attempt;
    try {
      media.currentTime = 0;
      await media.play();
      if (id !== attempt) return;
      unlocked = true;
      showStatus();
    } catch {
      if (id !== attempt || !enabled) return;
      unlocked = false;
      if (context?.state === 'running' && buffer) {
        source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        source.start();
      } else {
        hint.textContent = 'Audio blocked. Tap Test sound and check media volume.';
        hint.hidden = false;
      }
    }
  }

  function toggle(value) {
    enabled = value;
    button.setAttribute('aria-pressed', enabled);
    button.title = enabled ? 'Mute notifications' : 'Unmute notifications';
    button.replaceChildren(icon(enabled ? 'speaker' : 'mute'), enabled ? 'Sound on' : 'Sound off');
    if (!enabled) stop();
    showStatus();
  }
  button.onclick = () => {
    toggle(!enabled);
    if (enabled) chime();
  };
  test.onclick = () => {
    toggle(true);
    chime();
  };
  for (const event of ['touchend', 'click', 'keydown', 'submit']) {
    document.addEventListener(
      event,
      (e) => {
        if (!button.contains(e.target) && !test.contains(e.target)) unlock();
      },
      { capture: true, passive: true }
    );
  }
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      prepare();
      showStatus();
    }
  });
  prepare();
  showStatus();
  return chime;
}
