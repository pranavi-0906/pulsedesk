async function session(action, credentials = {}) {
  const res = await fetch('/api/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, ...credentials }),
  });
  const result = await res.json();
  if (!res.ok) throw new Error(result.error || 'Unable to sign in.');
  return result;
}

export async function signIn(view) {
  const sharedDisplay = view === 'display' && /^#[a-f0-9]{64}$/.test(location.hash);
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('pulse-session') : null;
  if (!sharedDisplay) {
    if (channel) channel.onmessage = () => location.reload();
    window.addEventListener('pageshow', (e) => {
      if (e.persisted) location.reload();
    });
  }
  function reveal(user) {
    if (view === 'desk') {
      document.querySelector('nav a[target]').href = '/display#' + user.room;
    }
    const logout = document.querySelector('#logout');
    logout.hidden = sharedDisplay;
    logout.onclick = async () => {
      logout.disabled = true;
      try {
        await session('logout');
        channel?.postMessage('logout');
        location.reload();
      } catch {
        logout.disabled = false;
        logout.textContent = 'Retry logout';
      }
    };
    document.body.classList.remove('locked');
  }
  if (sharedDisplay) return reveal();
  const panel = document.createElement('section');
  panel.className = 'signin';
  panel.innerHTML = `
    <div class="login-card panel">
      <div class="login-art banner">
        <div class="brand"><img src="/mark.svg" alt="">PulseDesk</div>
        <p>Appointment queue</p>
      </div>
      <form id="login">
        <h1>Staff sign in</h1>
        <p>Sign in to open your shared patient queue.</p>
        <label>Username<input name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="64"></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required maxlength="256"></label>
        <p class="login-error" role="alert"></p>
        <button class="primary" disabled>Sign in</button>
      </form>
    </div>`;
  document.body.prepend(panel);
  const form = panel.querySelector('form');
  const button = form.querySelector('button');
  const message = panel.querySelector('[role=alert]');
  const finish = (user) => {
    form.reset();
    panel.remove();
    reveal(user);
  };
  try {
    const current = await session('check');
    if (current.signedIn) return finish(current);
  } catch {
    message.textContent = 'Check your connection and sign in again.';
  }
  button.disabled = false;
  await new Promise((resolve) => {
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      message.textContent = '';
      try {
        const user = await session('login', Object.fromEntries(new FormData(form)));
        finish(user);
        resolve();
      } catch (error) {
        message.textContent = error.message;
        button.disabled = false;
      }
    };
  });
}
