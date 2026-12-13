import { apiRequest } from './api.js';
import { renderPlayerAvatar, renderRoleBadge, renderTeamCrest } from './components.js';
import { copyText, escapeHtml, formatLakhs, getShareUrls, refreshIcons, showToast } from './ui.js';

export async function mountSquadView({ roomCode, teamId, isSharePage = false }) {
  const heroEl = document.getElementById('squadHero');
  const statsEl = document.getElementById('squadStats');
  const roleEl = document.getElementById('roleBreakdownGrid');
  const tableEl = document.getElementById('squadTableBody');

  try {
    const data = await apiRequest(`/api/public/rooms/${roomCode}/teams/${teamId}/squad`);
    const { room, team, squad, roleBreakdown } = data;
    const shareUrl = `${window.location.origin}/auction/${roomCode}/team/${team.id}`;
    const share = getShareUrls(shareUrl, `Check out ${team.teamName}'s official squad from ${room.roomName} on CricBid Arena!`);

    heroEl.innerHTML = `
      <div class="flex items-center justify-between flex-wrap gap-md">
        <div class="flex items-center gap-md">
          ${renderTeamCrest(team, 68)}
          <div>
            <div class="flex items-center gap-sm flex-wrap">
              <span class="badge badge-gold">${escapeHtml(room.roomName)}</span>
              <span class="badge ${isSharePage ? 'badge-live' : 'badge-neutral'}">${isSharePage ? 'OFFICIAL SHAREABLE SQUAD' : 'TEAM SQUAD'}</span>
            </div>
            <h1 style="margin:8px 0 4px;font-size:1.85rem;">${escapeHtml(team.teamName)}</h1>
            <div class="text-muted">Team Captain: <strong style="color:var(--text-primary);">${escapeHtml(team.captainName)}</strong></div>
          </div>
        </div>
        <div class="flex flex-wrap gap-sm">
          <button id="shareSquadBtn" class="btn btn-primary btn-sm">
            <i data-lucide="share-2" style="width:15px;height:15px;"></i> SHARE TEAM SQUAD
          </button>
          <button id="copySquadLinkBtn" class="btn btn-gold btn-sm">
            <i data-lucide="copy" style="width:15px;height:15px;"></i> COPY SQUAD LINK
          </button>
          <a href="/api/public/rooms/${roomCode}/teams/${team.id}/pdf" class="btn btn-secondary btn-sm">
            <i data-lucide="file-down" style="width:15px;height:15px;"></i> DOWNLOAD SQUAD PDF
          </a>
          <a href="/api/public/rooms/${roomCode}/teams/${team.id}/report" class="btn btn-outline btn-sm">
            <i data-lucide="file-spreadsheet" style="width:15px;height:15px;"></i> DOWNLOAD TEAM REPORT
          </a>
        </div>
      </div>
      <div class="flex flex-wrap gap-sm mt-md">
        <a href="${share.whatsapp}" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Share on WhatsApp</a>
        <a href="${share.telegram}" target="_blank" rel="noopener" class="btn btn-sm btn-outline">Share on Telegram</a>
        <a href="/auction/${roomCode}/results" class="btn btn-sm btn-outline">All Teams & Final Results</a>
      </div>
    `;

    document.getElementById('copySquadLinkBtn').addEventListener('click', () => {
      copyText(shareUrl, 'Permanent squad link');
    });

    document.getElementById('shareSquadBtn').addEventListener('click', async () => {
      if (navigator.share) {
        try {
          await navigator.share({
            title: `${team.teamName} — CricBid Arena Squad`,
            text: `View ${team.teamName}'s complete cricket auction squad!`,
            url: shareUrl,
          });
          return;
        } catch {
          // Fall back to clipboard copy
        }
      }
      copyText(shareUrl, 'Squad share link');
    });

    statsEl.innerHTML = `
      <div class="stat-tile"><div class="stat-label">Initial Purse</div><div class="stat-value mono">${formatLakhs(team.startingPurseLakhs)}</div></div>
      <div class="stat-tile"><div class="stat-label">Total Spent</div><div class="stat-value mono text-gold">${formatLakhs(team.totalSpendingLakhs)}</div></div>
      <div class="stat-tile"><div class="stat-label">Remaining Purse</div><div class="stat-value mono text-emerald">${formatLakhs(team.remainingPurseLakhs)}</div></div>
      <div class="stat-tile"><div class="stat-label">Players Purchased</div><div class="stat-value mono">${team.playersPurchasedCount}</div></div>
    `;

    const roles = ['Batter', 'Bowler', 'All-Rounder', 'Batter-Wicketkeeper'];
    roleEl.innerHTML = roles
      .map((r) => {
        const list = roleBreakdown[r] || [];
        return `
          <div class="stat-tile">
            <div class="flex items-center justify-between mb-md">
              ${renderRoleBadge(r)}
              <span class="mono" style="font-weight:800;">${list.length}</span>
            </div>
            ${list.length === 0
              ? '<div class="text-muted" style="font-size:0.82rem;">None purchased</div>'
              : list
                  .map(
                    (p) => `
                  <div class="flex items-center justify-between gap-sm" style="padding:5px 0;border-bottom:1px solid rgba(148,163,184,0.08);font-size:0.85rem;">
                    <span>${escapeHtml(p.playerName)}</span>
                    <span class="mono text-emerald">${formatLakhs(p.purchasePriceLakhs)}</span>
                  </div>
                `
                  )
                  .join('')}
          </div>
        `;
      })
      .join('');

    if (squad.length === 0) {
      tableEl.innerHTML = '<tr><td colspan="5" class="text-muted">No players purchased by this team yet.</td></tr>';
    } else {
      tableEl.innerHTML = squad
        .map(
          (p, idx) => `
          <tr>
            <td class="mono text-muted">${idx + 1}</td>
            <td>
              <div class="flex items-center gap-sm">
                ${renderPlayerAvatar(p, 40)}
                <div>
                  <div style="font-weight:700;">${escapeHtml(p.playerName)}</div>
                  <div class="text-muted" style="font-size:0.76rem;">${escapeHtml(p.nationality || '')}</div>
                </div>
              </div>
            </td>
            <td>${renderRoleBadge(p.role)}</td>
            <td class="mono text-muted">${formatLakhs(p.basePriceLakhs)}</td>
            <td class="mono text-emerald" style="font-weight:800;">${formatLakhs(p.purchasePriceLakhs)}</td>
          </tr>
        `
        )
        .join('');
    }
    refreshIcons();
  } catch (err) {
    heroEl.innerHTML = `<div class="text-crimson">${escapeHtml(err.message)}</div>`;
    showToast(err.message, 'error');
  }
}
