import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderPlayerAvatar, renderRoleBadge, renderTeamCrest } from '../components.js';
import { escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'captain-dash', roomCode, user });

  if (!user || user.role !== 'captain') {
    document.getElementById('captainHero').innerHTML = `
      <h2>Captain Authentication Required</h2>
      <p class="text-muted">Please sign in with your room code, captain username, and access credential.</p>
      <a href="/captain/login" class="btn btn-primary mt-sm">Go to Captain Login</a>
    `;
    return;
  }

  try {
    const data = await apiRequest(`/api/captain/rooms/${roomCode}/dashboard`, { roomCode });
    const { room, team, poolPlayers, purchasedSquad } = data;

    document.getElementById('squadPageBtn').href = `/auction/${roomCode}/squad/${team.id}`;
    document.getElementById('poolCountBadge').textContent = `${poolPlayers.length} Players`;

    document.getElementById('captainHero').innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-md">
        <div class="flex items-center gap-md">
          ${renderTeamCrest(team, 64)}
          <div>
            <div class="flex items-center gap-sm flex-wrap">
              <span class="badge badge-gold">${escapeHtml(room.roomName)}</span>
              <span class="badge ${room.auctionStatus === 'live' ? 'badge-live' : 'badge-neutral'}">${escapeHtml(room.auctionStatus.toUpperCase())}</span>
            </div>
            <h1 style="margin:8px 0 2px;font-size:1.75rem;">${escapeHtml(team.teamName)}</h1>
            <div class="text-muted">Captain: <strong style="color:var(--text-primary);">${escapeHtml(team.captainName)}</strong> (@${escapeHtml(team.captainUsername)})</div>
          </div>
        </div>
        <div class="flex gap-sm flex-wrap">
          <a href="/auction/${roomCode}/live" class="btn btn-gold btn-lg">
            <i data-lucide="gavel" style="width:17px;height:17px;"></i> Enter Live Bidding Arena
          </a>
        </div>
      </div>
    `;

    document.getElementById('captainStats').innerHTML = `
      <div class="stat-tile">
        <div class="stat-label">Initial Virtual Purse</div>
        <div class="stat-value mono">${formatLakhs(team.startingPurseLakhs)}</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Remaining Purse</div>
        <div class="stat-value mono text-emerald">${formatLakhs(team.remainingPurseLakhs)}</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Auction Pool Size</div>
        <div class="stat-value mono">${team.poolPlayersCount}</div>
      </div>
      <div class="stat-tile">
        <div class="stat-label">Purchased Players</div>
        <div class="stat-value mono text-gold">${team.playersPurchasedCount}</div>
      </div>
    `;

    const poolEl = document.getElementById('poolPreviewList');
    if (poolPlayers.length === 0) {
      poolEl.innerHTML = `<div class="text-muted">No players registered in the auction pool yet. The Host will add players before starting the auction.</div>`;
    } else {
      poolEl.innerHTML = poolPlayers
        .map(
          (p) => `
          <div class="stat-tile flex items-center justify-between gap-sm">
            <div class="flex items-center gap-sm">
              ${renderPlayerAvatar(p, 44)}
              <div>
                <div style="font-weight:700;">${escapeHtml(p.playerName)}</div>
                <div class="mt-sm">${renderRoleBadge(p.role)}</div>
              </div>
            </div>
            <div style="text-align:right;">
              <div class="mono text-gold" style="font-weight:700;">${formatLakhs(p.basePriceLakhs)}</div>
              <span class="badge badge-neutral" style="font-size:0.68rem;">${escapeHtml(p.auctionStatus)}</span>
            </div>
          </div>
        `
        )
        .join('');
    }

    const squadEl = document.getElementById('purchasedSquadList');
    if (purchasedSquad.length === 0) {
      squadEl.innerHTML = `<div class="text-muted">No players purchased in the auction yet.</div>`;
    } else {
      squadEl.innerHTML = purchasedSquad
        .map(
          (p) => `
          <div class="stat-tile flex items-center justify-between gap-sm">
            <div class="flex items-center gap-sm">
              ${renderPlayerAvatar(p, 44)}
              <div>
                <div style="font-weight:700;">${escapeHtml(p.playerName)}</div>
                <div class="mt-sm">${renderRoleBadge(p.role)}</div>
              </div>
            </div>
            <div class="mono text-emerald" style="font-weight:800;">${formatLakhs(p.purchasePriceLakhs)}</div>
          </div>
        `
        )
        .join('');
    }

    refreshIcons();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
