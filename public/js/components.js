import { escapeHtml, formatLakhs, refreshIcons } from './ui.js';

export function renderTeamCrest(team, size = 44) {
  const color = escapeHtml(team.teamColor || '#10b981');
  const code = escapeHtml(team.shortCode || 'TM');
  const style = `width:${size}px;height:${size}px;background:linear-gradient(135deg, ${color}, #0b1324);`;
  if (team.teamLogoUrl) {
    return `<div class="team-crest" style="${style}"><img src="${escapeHtml(team.teamLogoUrl)}" alt="${escapeHtml(team.teamName)}"></div>`;
  }
  return `<div class="team-crest" style="${style}">${code}</div>`;
}

export function renderPlayerAvatar(player, size = 52) {
  const initials = String(player.playerName || 'PL')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();
  const style = `width:${size}px;height:${size}px;`;
  if (player.photoUrl) {
    return `<div class="player-avatar" style="${style}"><img src="${escapeHtml(player.photoUrl)}" alt="${escapeHtml(player.playerName)}"></div>`;
  }
  return `<div class="player-avatar" style="${style}">${escapeHtml(initials)}</div>`;
}

export function renderRoleBadge(role) {
  const safeRole = escapeHtml(role);
  const cls = `role-${String(role || '').replace(/\s+/g, '-')}`;
  let icon = 'user';
  if (role === 'Batter') icon = 'swords';
  else if (role === 'Bowler') icon = 'flame';
  else if (role === 'All-Rounder') icon = 'zap';
  else if (role === 'Batter-Wicketkeeper') icon = 'shield';
  return `<span class="role-badge ${cls}"><i data-lucide="${icon}" style="width:13px;height:13px;"></i>${safeRole}</span>`;
}

export function renderTeamListPanel(container, state, { myTeamId = null } = {}) {
  if (!container || !state) return;
  const { teams, room } = state;
  container.innerHTML = teams
    .map((t) => {
      const pct = Math.max(0, Math.min(100, Math.round((t.remainingPurseLakhs / (room.startingPurseLakhs || 10000)) * 100)));
      const isLeading = t.isLeading;
      const isMine = myTeamId && myTeamId === t.id;
      return `
        <div class="auction-team-row ${isLeading ? 'leading' : ''} ${isMine ? 'my-team' : ''}">
          <div class="flex items-center justify-between gap-sm">
            <div class="flex items-center gap-sm" style="min-width:0;">
              ${renderTeamCrest(t, 36)}
              <div style="min-width:0;">
                <div style="font-weight:700;font-size:0.88rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
                  ${escapeHtml(t.teamName)}
                </div>
                <div class="text-muted" style="font-size:0.75rem;">
                  ${escapeHtml(t.captainName)} • ${t.playersPurchasedCount} bought
                </div>
              </div>
            </div>
            <div style="text-align:right;flex-shrink:0;">
              <div class="mono text-emerald" style="font-weight:800;font-size:0.88rem;">${formatLakhs(t.remainingPurseLakhs)}</div>
              ${isLeading ? '<span class="badge badge-gold" style="font-size:0.64rem;padding:2px 6px;">LEADING</span>' : ''}
            </div>
          </div>
          <div class="purse-bar mt-sm">
            <div class="purse-bar-fill" style="width:${pct}%;"></div>
          </div>
        </div>
      `;
    })
    .join('');
  refreshIcons();
}

export function renderBidFeedPanel(container, state) {
  if (!container || !state) return;
  const { recentBids = [], recentEvents = [] } = state;
  let html = '<div class="stat-label" style="margin-bottom:4px;">Live Bids</div>';
  if (recentBids.length === 0) {
    html += '<div class="text-muted" style="font-size:0.84rem;padding:10px 4px;">No bids placed yet for this round.</div>';
  } else {
    html += recentBids
      .slice(0, 10)
      .map(
        (b, idx) => `
          <div class="bid-feed-item" style="border-left-color:${escapeHtml(b.teamColor || '#10b981')};${idx === 0 ? 'background:rgba(245,158,11,0.12);' : ''}">
            <div style="min-width:0;">
              <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(b.teamName)}</div>
              <div class="text-muted" style="font-size:0.74rem;">${escapeHtml(b.captainName)} • ${escapeHtml(b.playerName || '')}</div>
            </div>
            <div class="mono text-gold" style="font-weight:800;">${formatLakhs(b.bidAmountLakhs)}</div>
          </div>
        `
      )
      .join('');
  }

  html += '<div class="stat-label" style="margin:12px 0 4px;">Recent Activity</div>';
  html += recentEvents
    .slice(0, 10)
    .map((ev) => {
      const label = formatEventLine(ev);
      return `<div style="font-size:0.8rem;color:var(--text-secondary);padding:6px 8px;border-radius:8px;background:rgba(9,14,26,0.55);">${escapeHtml(label)}</div>`;
    })
    .join('');

  container.innerHTML = html;
}

function formatEventLine(ev) {
  const p = ev.payload || {};
  switch (ev.eventType) {
    case 'BID_PLACED':
      return `${p.teamName || ev.teamName} bid ${p.formattedAmount || ''} on ${p.playerName || ev.playerName}`;
    case 'PLAYER_SOLD':
      return `SOLD! ${p.playerName || ev.playerName} to ${p.teamName || ev.teamName} for ${p.formattedPrice || ''}`;
    case 'PLAYER_UNSOLD':
      return `UNSOLD: ${p.playerName || ev.playerName}`;
    case 'PLAYER_ON_STAGE':
      return `Now on stage: ${p.playerName || ev.playerName} (${p.role || ''})`;
    case 'SALE_UNDONE':
      return `Sale undone: ${p.playerName || ''} returned to pool`;
    case 'ALL_UNSOLD_REQUEUED':
      return `Resent ${p.count || ''} unsold player(s) back to live auction`;
    case 'AUCTION_STARTED':
      return 'Auction went LIVE';
    case 'AUCTION_PAUSED':
      return 'Auction paused by host';
    case 'AUCTION_RESUMED':
      return 'Auction resumed';
    case 'AUCTION_ENDED':
      return 'Auction completed!';
    default:
      return ev.eventType.replace(/_/g, ' ');
  }
}

export function renderAuctionStage(container, state, { gavelBanner = null, remainingSeconds = null, isHost = false } = {}) {
  if (!container || !state) return;
  const { room, currentPlayer, leadingTeam, poolStats } = state;

  if (room.auctionStatus === 'completed') {
    container.innerHTML = `
      <div style="text-align:center;margin:auto;max-width:520px;">
        <span class="badge badge-gold">AUCTION COMPLETED</span>
        <h2 style="font-size:2rem;margin:14px 0 10px;">The Gavel Has Fallen!</h2>
        <p class="text-muted">All teams and final squads have been locked. Explore the complete auction results and shareable squad links.</p>
        <a href="/auction/${escapeHtml(room.roomCode)}/results" class="btn btn-gold btn-lg mt-md">
          <i data-lucide="trophy" style="width:18px;height:18px;"></i> View Final Results
        </a>
      </div>
    `;
    refreshIcons();
    return;
  }

  if (!currentPlayer) {
    const hasUnsold = poolStats.unsold > 0;
    container.innerHTML = `
      <div style="text-align:center;margin:auto;max-width:540px;">
        <span class="badge ${hasUnsold ? 'badge-gold' : 'badge-neutral'}">${escapeHtml(room.auctionStatus.toUpperCase())}</span>
        <h2 style="font-size:1.85rem;margin:14px 0 8px;">
          ${poolStats.pending > 0 ? 'Loading Next Player on Stage...' : hasUnsold ? 'Round Complete — Unsold Players Ready' : 'All Players Auctioned'}
        </h2>
        <p class="text-muted">
          ${poolStats.pending > 0
            ? `${poolStats.pending} player(s) queued in line. Host can also start or pick the next player.`
            : hasUnsold
              ? `${poolStats.unsold} player(s) went unsold. The Host can resend all unsold players back into the live auction or conclude now.`
              : 'All queued players have been completed. Host can conclude the auction to generate final squads.'}
        </p>
        ${isHost && hasUnsold && poolStats.pending === 0
          ? `<div class="flex flex-wrap gap-sm mt-md" style="justify-content:center;">
              <button type="button" id="stageReauctionAllBtn" class="btn btn-gold btn-lg">
                <i data-lucide="rotate-ccw" style="width:18px;height:18px;"></i> Resend All Unsold Players (${poolStats.unsold})
              </button>
              <button type="button" id="stageEndAuctionBtn" class="btn btn-danger">End Auction</button>
            </div>`
          : ''}
      </div>
    `;
    refreshIcons();
    return;
  }

  const initials = String(currentPlayer.playerName || 'PL')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0] || '')
    .join('')
    .toUpperCase();

  const displayBid = room.currentHighestBidLakhs
    ? formatLakhs(room.currentHighestBidLakhs)
    : formatLakhs(currentPlayer.basePriceLakhs);

  const bidCaption = room.currentHighestBidLakhs ? 'CURRENT HIGHEST BID' : 'OPENING BASE PRICE';
  const secs = remainingSeconds !== null ? remainingSeconds : room.bidTimerSeconds;
  const urgentClass = secs <= 5 && room.auctionStatus === 'live' ? 'urgent' : '';

  const overlayHtml = gavelBanner
    ? `
      <div class="gavel-overlay">
        <div class="gavel-stamp ${gavelBanner.type}">${gavelBanner.type === 'sold' ? 'SOLD!' : 'UNSOLD'}</div>
        <h2 style="font-size:1.7rem;margin:18px 0 6px;">${escapeHtml(gavelBanner.playerName)}</h2>
        ${gavelBanner.type === 'sold'
          ? `<p style="font-size:1.15rem;color:var(--gold-light);font-weight:700;margin:0;">
              Acquired by ${escapeHtml(gavelBanner.teamName)} for <span class="mono">${formatLakhs(gavelBanner.soldPriceLakhs)}</span>
            </p>`
          : `<p class="text-muted" style="margin:0;">Player moved to unsold pool (available for re-auction)</p>`}
      </div>
    `
    : '';

  container.innerHTML = `
    ${overlayHtml}
    <div class="flex items-center justify-between flex-wrap gap-sm">
      <div class="flex items-center gap-sm">
        <span class="badge ${room.auctionStatus === 'live' ? 'badge-live' : 'badge-gold'}">${escapeHtml(room.auctionStatus.toUpperCase())}</span>
        <span class="badge badge-neutral">Lot #${currentPlayer.auctionOrder || 1}</span>
      </div>
      <div class="text-muted" style="font-size:0.84rem;">
        Sold: <strong class="text-emerald">${poolStats.sold}</strong> • Pending: <strong>${poolStats.pending}</strong> • Unsold: <strong>${poolStats.unsold}</strong>
      </div>
    </div>

    <div class="stage-player-hero">
      <div class="stage-player-photo">
        ${currentPlayer.photoUrl
          ? `<img src="${escapeHtml(currentPlayer.photoUrl)}" alt="${escapeHtml(currentPlayer.playerName)}">`
          : `<div class="stage-player-initials">${escapeHtml(initials)}</div>`}
      </div>
      <div>
        <div class="flex items-center flex-wrap gap-sm">
          ${renderRoleBadge(currentPlayer.role)}
          ${currentPlayer.nationality ? `<span class="badge badge-neutral">${escapeHtml(currentPlayer.nationality)}</span>` : ''}
          ${currentPlayer.age ? `<span class="badge badge-neutral">Age ${escapeHtml(currentPlayer.age)}</span>` : ''}
        </div>
        <h1 class="stage-player-name">${escapeHtml(currentPlayer.playerName)}</h1>
        <p class="text-muted" style="margin:0 0 12px;max-width:560px;">
          ${escapeHtml(currentPlayer.description || 'Registered auction marquee player ready for live franchise bidding.')}
        </p>
        <div class="flex items-center flex-wrap gap-md">
          <div>
            <span class="bid-metric-label">BASE PRICE</span>
            <div class="mono" style="font-weight:800;font-size:1.1rem;">${formatLakhs(currentPlayer.basePriceLakhs)}</div>
          </div>
          <div>
            <span class="bid-metric-label">NEXT MIN BID</span>
            <div class="mono text-emerald" style="font-weight:800;font-size:1.1rem;">${formatLakhs(currentPlayer.minNextBidLakhs)}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="stage-bid-bar" id="stageBidBar">
      <div>
        <div class="bid-metric-label">${bidCaption}</div>
        <div class="bid-metric-amount">${displayBid}</div>
      </div>

      <div class="countdown-ring ${urgentClass}" id="countdownRing">
        <div style="text-align:center;">
          <div class="countdown-seconds" id="countdownDigits">${room.auctionStatus === 'paused' ? 'PAUSE' : secs}</div>
          <div style="font-size:0.65rem;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.08em;">
            ${room.auctionStatus === 'paused' ? 'Paused' : 'Seconds'}
          </div>
        </div>
      </div>

      <div style="text-align:right;">
        <div class="bid-metric-label">LEADING FRANCHISE</div>
        ${leadingTeam
          ? `<div class="flex items-center gap-sm" style="justify-content:flex-end;margin-top:6px;">
              ${renderTeamCrest(leadingTeam, 36)}
              <div style="text-align:left;">
                <div style="font-weight:800;font-size:1rem;">${escapeHtml(leadingTeam.teamName)}</div>
                <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(leadingTeam.captainName)}</div>
              </div>
            </div>`
          : `<div class="text-muted" style="font-weight:600;margin-top:6px;">Awaiting Opening Bid</div>`}
      </div>
    </div>
  `;
  refreshIcons();
}
