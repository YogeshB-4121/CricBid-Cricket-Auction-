import { loginCaptain, resolveCurrentSession } from '../auth.js';
import { refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const user = await resolveCurrentSession();
  renderNavbar({ active: 'captain-login', user });

  document.getElementById('captainLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('loginBtn');
    const credential = document.getElementById('credential').value.trim();
    if (!credential) {
      showToast('Please enter your captain access credential.', 'error');
      return;
    }

    btn.disabled = true;
    try {
      const res = await loginCaptain({ credential });
      showToast(`Welcome Captain ${res.user.captainName} (${res.user.teamName})!`, 'success');
      window.location.href = `/auction/${res.user.roomCode}/captain`;
    } catch (err) {
      showToast(err.message, 'error');
      btn.disabled = false;
    }
  });

  refreshIcons();
}

init();
