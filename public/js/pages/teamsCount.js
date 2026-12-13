import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'teams-count', roomCode, user });

  const grid = document.getElementById('countGrid');
  document.getElementById('backToTeamsLink').href = `/setup/${roomCode}/teams`;
  let selected = 4;

  try {
    const info = await apiRequest(`/api/rooms/${roomCode}`, { roomCode });
    selected = info.room.numberOfTeams || 4;
  } catch (err) {
    showToast(err.message, 'error');
  }

  function render() {
    let html = '';
    for (let n = 2; n <= 20; n += 1) {
      html += `<button type="button" class="count-pill ${n === selected ? 'active' : ''}" data-count="${n}">${n}</button>`;
    }
    grid.innerHTML = html;
  }
  render();

  grid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-count]');
    if (!btn) return;
    selected = Number(btn.dataset.count);
    render();
  });

  document.getElementById('saveCountBtn').addEventListener('click', async () => {
    try {
      await apiRequest(`/api/rooms/${roomCode}/team-count`, {
        method: 'PUT',
        body: { numberOfTeams: selected },
        roomCode,
      });
      showToast(`Team count updated to ${selected}`, 'success');
      window.location.href = `/setup/${roomCode}/teams`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  refreshIcons();
}

init();
