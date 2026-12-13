import { resolveCurrentSession } from '../auth.js';
import { getRoomCodeFromPath, refreshIcons, renderNavbar } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: '', roomCode, user });

  if (user && user.role === 'host') {
    window.location.href = `/auction/${roomCode}/host/pool`;
    return;
  }

  if (roomCode) {
    document.getElementById('dashLink').href = `/auction/${roomCode}/captain`;
    document.getElementById('liveLink').href = `/auction/${roomCode}/live`;
  }
  refreshIcons();
}

init();
