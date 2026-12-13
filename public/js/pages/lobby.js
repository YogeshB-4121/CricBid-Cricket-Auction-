import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderTeamCrest } from '../components.js';
import { connectRoomSocket } from '../socket.js';
import { copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'lobby', roomCode, user });

  function render(state) {
    const { room, teams, poolStats, spectatorCount } = state;
    document.getElementById('lobbyTitle').textContent = `${room.roomName} — Auction Lobby`;
    document.getElementById('lobbyStatusBadge').textContent = room.auctionStatus.toUpperCase();

    const actions = document.getElementById('lobbyActions');
    let btns = `
      <button id="copySpecLink" class="btn btn-outline">
        <i data-lucide="share-2" style="width:16px;height:16px;"></i> Copy Spectator Link
      </button>
    `;
    if (user && user.role === 'host') {
      btns += `
        <button id="hostStartBtn" class="btn btn-gold btn-lg">
          <i data-lucide="play" style="width:18px;height:18px;"></i> Start Live Auction
        </button>
      `;
    } else if (user && user.role === 'captain') {
      btns += `<a href="/auction/${roomCode}/live" class="btn btn-primary">Enter Live Bidding Arena</a>`;
    } else {
      btns += `<a href="/auction/${roomCode}/watch" class="btn btn-primary">Open Spectator Stream</a>`;
    }
    actions.innerHTML = btns;

    const copyBtn = document.getElementById('copySpecLink');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => copyText(`${window.location.origin}/auction/${roomCode}/watch`, 'Live Spectator link'));
    }
    const startBtn = document.getElementById('hostStartBtn');
    if (startBtn) {
      startBtn.addEventListener('click', async () => {
        try {
          await apiRequest(`/api/host/rooms/${roomCode}/auction/start`, { method: 'POST', roomCode });
          window.location.href = `/auction/${roomCode}/host`;
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    }

    document.getElementById('lobbyStats').innerHTML = `
      <div class="stat-tile"><div class="stat-label">Franchises</div><div class="stat-value mono">${teams.length}</div></div>
      <div class="stat-tile"><div class="stat-label">Player Pool</div><div class="stat-value mono text-gold">${poolStats.total} Players</div></div>
      <div class="stat-tile"><div class="stat-label">Live Viewers</div><div class="stat-value mono text-emerald">${spectatorCount}</div></div>
    `;

    document.getElementById('lobbyTeamsGrid').innerHTML = teams
      .map(
        (t) => `
        <div class="stat-tile">
          <div class="flex items-center gap-sm">
            ${renderTeamCrest(t, 44)}
            <div>
              <div style="font-weight:800;">${escapeHtml(t.teamName)}</div>
              <div class="text-muted" style="font-size:0.82rem;">Captain: ${escapeHtml(t.captainName)}</div>
            </div>
          </div>
          <div class="flex justify-between items-center mt-md">
            <span class="text-muted" style="font-size:0.8rem;">Purse Ready</span>
            <span class="mono text-emerald" style="font-weight:800;">${formatLakhs(t.remainingPurseLakhs)}</span>
          </div>
        </div>
      `
      )
      .join('');

    refreshIcons();

    if (room.auctionStatus === 'live') {
      if (user && user.role === 'host') window.location.href = `/auction/${roomCode}/host`;
      else if (user && user.role === 'captain') window.location.href = `/auction/${roomCode}/live`;
      else window.location.href = `/auction/${roomCode}/watch`;
    }
  }

  try {
    const initial = await apiRequest(`/api/public/rooms/${roomCode}/state`);
    render(initial);
    connectRoomSocket({
      roomCode,
      mode: user ? user.role : 'spectator',
      onState: render,
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
