import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderPlayerAvatar, renderRoleBadge, renderTeamCrest } from '../components.js';
import { copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'results', roomCode, user });

  try {
    const data = await apiRequest(`/api/public/rooms/${roomCode}/results`);
    const { room, stats, teams, unsoldPlayers } = data;
    const resultsUrl = `${window.location.origin}/auction/${roomCode}/results`;

    document.getElementById('resultsHero').innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-md">
        <div>
          <span class="badge ${room.auctionStatus === 'completed' ? 'badge-live' : 'badge-gold'}">
            ${room.auctionStatus === 'completed' ? 'AUCTION COMPLETED' : `STATUS: ${escapeHtml(room.auctionStatus.toUpperCase())}`}
          </span>
          <h1 style="margin:8px 0 4px;font-size:1.85rem;">${escapeHtml(room.roomName)} — Final Results</h1>
          <div class="text-muted">Room Code: <strong class="mono">${escapeHtml(room.roomCode)}</strong> • Hosted by ${escapeHtml(room.hostName)}</div>
        </div>
        <button id="copyResultsBtn" class="btn btn-gold">
          <i data-lucide="share-2" style="width:16px;height:16px;"></i> Copy Overall Results Link
        </button>
      </div>
    `;

    document.getElementById('copyResultsBtn').addEventListener('click', () => {
      copyText(resultsUrl, 'Final Auction Results link');
    });

    const highest = stats.highestPricedPlayer;
    document.getElementById('resultsStatsGrid').innerHTML = `
      <div class="stat-tile"><div class="stat-label">Total Players Auctioned</div><div class="stat-value mono">${stats.totalPlayers}</div></div>
      <div class="stat-tile"><div class="stat-label">Total Sold</div><div class="stat-value mono text-emerald">${stats.totalSold}</div></div>
      <div class="stat-tile"><div class="stat-label">Total Unsold</div><div class="stat-value mono">${stats.totalUnsold}</div></div>
      <div class="stat-tile">
        <div class="stat-label">Highest-Priced Player</div>
        <div class="stat-value mono text-gold" style="font-size:1.15rem;">
          ${highest ? `${escapeHtml(highest.playerName)} (${formatLakhs(highest.purchasePriceLakhs)})` : '-'}
        </div>
      </div>
    `;

    const grid = document.getElementById('teamsResultsGrid');
    grid.innerHTML = teams
      .map((t) => {
        const shareUrl = `${window.location.origin}/auction/${roomCode}/team/${t.id}`;
        const squadRows = t.squad.length === 0
          ? '<div class="text-muted" style="font-size:0.86rem;">No players acquired.</div>'
          : t.squad
              .map(
                (p) => `
              <div class="flex items-center justify-between gap-sm" style="padding:7px 0;border-bottom:1px solid rgba(148,163,184,0.08);">
                <div class="flex items-center gap-sm">
                  ${renderPlayerAvatar(p, 34)}
                  <div>
                    <div style="font-weight:700;font-size:0.88rem;">${escapeHtml(p.playerName)}</div>
                    <div style="font-size:0.74rem;">${escapeHtml(p.role)}</div>
                  </div>
                </div>
                <span class="mono text-emerald" style="font-weight:800;">${formatLakhs(p.purchasePriceLakhs)}</span>
              </div>
            `
              )
              .join('');

        return `
          <div class="card">
            <div class="flex items-center justify-between gap-sm flex-wrap">
              <div class="flex items-center gap-sm">
                ${renderTeamCrest(t, 48)}
                <div>
                  <h3 style="margin:0;font-size:1.15rem;">${escapeHtml(t.teamName)}</h3>
                  <div class="text-muted" style="font-size:0.82rem;">Captain: ${escapeHtml(t.captainName)}</div>
                </div>
              </div>
              <span class="badge badge-neutral">${t.playersPurchasedCount} Players</span>
            </div>

            <div class="grid-3 mt-md">
              <div class="stat-tile" style="padding:10px;"><div class="stat-label">Spent</div><div class="mono text-gold" style="font-weight:800;">${formatLakhs(t.totalSpendingLakhs)}</div></div>
              <div class="stat-tile" style="padding:10px;"><div class="stat-label">Remaining</div><div class="mono text-emerald" style="font-weight:800;">${formatLakhs(t.remainingPurseLakhs)}</div></div>
              <div class="stat-tile" style="padding:10px;"><div class="stat-label">Top Buy</div><div style="font-weight:700;font-size:0.84rem;">${t.mostExpensivePlayer ? escapeHtml(t.mostExpensivePlayer.playerName) : '-'}</div></div>
            </div>

            <div class="text-muted mt-md" style="font-size:0.8rem;">
              Bat: ${t.roleCounts.Batter} • Bowl: ${t.roleCounts.Bowler} • AR: ${t.roleCounts['All-Rounder']} • WK: ${t.roleCounts['Batter-Wicketkeeper']}
            </div>

            <div class="mt-md" style="max-height:240px;overflow-y:auto;">${squadRows}</div>

            <div class="flex flex-wrap gap-sm mt-md">
              <a href="/auction/${roomCode}/team/${t.id}" class="btn btn-sm btn-primary">Shareable Squad Page</a>
              <button type="button" class="btn btn-sm btn-outline copy-team-link" data-url="${escapeHtml(shareUrl)}">Copy Squad Link</button>
              <a href="/api/public/rooms/${roomCode}/teams/${t.id}/pdf" class="btn btn-sm btn-secondary">PDF</a>
              <a href="/api/public/rooms/${roomCode}/teams/${t.id}/report" class="btn btn-sm btn-outline">CSV</a>
            </div>
          </div>
        `;
      })
      .join('');

    grid.querySelectorAll('.copy-team-link').forEach((btn) => {
      btn.addEventListener('click', () => copyText(btn.dataset.url, 'Team squad link'));
    });

    const unsoldEl = document.getElementById('unsoldList');
    if (unsoldPlayers.length === 0) {
      unsoldEl.innerHTML = '<div class="text-muted">All auctioned players were sold!</div>';
    } else {
      unsoldEl.innerHTML = unsoldPlayers
        .map(
          (p) => `
          <div class="stat-tile flex items-center justify-between gap-sm">
            <div class="flex items-center gap-sm">
              ${renderPlayerAvatar(p, 40)}
              <div>
                <div style="font-weight:700;">${escapeHtml(p.playerName)}</div>
                <div class="mt-sm">${renderRoleBadge(p.role)}</div>
              </div>
            </div>
            <div class="mono text-muted">${formatLakhs(p.basePriceLakhs)}</div>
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
