import { apiRequest } from '../api.js';
import { renderAuctionStage, renderBidFeedPanel, renderTeamListPanel } from '../components.js';
import { connectRoomSocket } from '../socket.js';
import { copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  renderNavbar({ active: 'watch', roomCode, user: null });

  document.getElementById('resultsLink').href = `/auction/${roomCode}/results`;
  document.getElementById('copyLinkBtn').addEventListener('click', () => {
    copyText(window.location.href, 'Live Spectator link');
  });

  document.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.toggle).classList.toggle('collapsed');
    });
  });

  let latestState = null;
  let gavelBanner = null;
  let serverOffsetMs = 0;

  function calcRemainingSeconds(state) {
    if (!state || !state.room || !state.room.timerEndsAt) {
      if (state && state.room && state.room.pausedRemainingMs) {
        return Math.ceil(state.room.pausedRemainingMs / 1000);
      }
      return state && state.room ? state.room.bidTimerSeconds : 15;
    }
    const nowAdjusted = Date.now() + serverOffsetMs;
    return Math.max(0, Math.ceil((new Date(state.room.timerEndsAt).getTime() - nowAdjusted) / 1000));
  }

  function renderAll(state) {
    latestState = state;
    if (state.room.serverNow) {
      serverOffsetMs = new Date(state.room.serverNow).getTime() - Date.now();
    }
    document.getElementById('roomTitleBar').textContent = `${state.room.roomName} (${state.room.roomCode})`;
    document.getElementById('spectatorBadge').textContent = `${state.spectatorCount || 1} Watching`;
    document.getElementById('teamCountLabel').textContent = String(state.teams.length);

    renderTeamListPanel(document.getElementById('teamsPanelBody'), state);
    renderBidFeedPanel(document.getElementById('bidFeedBody'), state);
    renderAuctionStage(document.getElementById('auctionStage'), state, {
      gavelBanner,
      remainingSeconds: calcRemainingSeconds(state),
    });

    const soldEl = document.getElementById('soldPlayersMini');
    const sold = state.soldPlayers || [];
    soldEl.innerHTML = sold.length === 0
      ? '<div class="text-muted" style="font-size:0.82rem;">No players sold yet.</div>'
      : sold
          .slice(0, 12)
          .map(
            (p) => `
            <div class="stat-tile flex items-center justify-between gap-sm" style="padding:8px 10px;">
              <div>
                <div style="font-weight:700;font-size:0.84rem;">${escapeHtml(p.playerName)}</div>
                <div class="text-muted" style="font-size:0.74rem;">${escapeHtml(p.soldToTeamName || '')}</div>
              </div>
              <div class="mono text-emerald" style="font-weight:800;font-size:0.84rem;">${formatLakhs(p.soldPriceLakhs)}</div>
            </div>
          `
          )
          .join('');
    refreshIcons();
  }

  setInterval(() => {
    if (!latestState || latestState.room.auctionStatus !== 'live' || !latestState.currentPlayer) return;
    const digits = document.getElementById('countdownDigits');
    const ring = document.getElementById('countdownRing');
    if (digits) {
      const rem = calcRemainingSeconds(latestState);
      digits.textContent = String(rem);
      if (ring) ring.classList.toggle('urgent', rem <= 5);
    }
  }, 250);

  try {
    const initial = await apiRequest(`/api/public/rooms/${roomCode}/state`);
    renderAll(initial);
    connectRoomSocket({
      roomCode,
      mode: 'spectator',
      onState: renderAll,
      onBid: () => {
        const bar = document.getElementById('stageBidBar');
        if (bar) {
          bar.classList.remove('bid-flash');
          void bar.offsetWidth;
          bar.classList.add('bid-flash');
        }
      },
      onSold: (sale) => {
        gavelBanner = { type: 'sold', ...sale };
        if (latestState) renderAll(latestState);
        setTimeout(() => {
          gavelBanner = null;
          if (latestState) renderAll(latestState);
        }, 2600);
      },
      onUnsold: (info) => {
        gavelBanner = { type: 'unsold', ...info };
        if (latestState) renderAll(latestState);
        setTimeout(() => {
          gavelBanner = null;
          if (latestState) renderAll(latestState);
        }, 2200);
      },
      onSpectatorCount: ({ spectatorCount }) => {
        document.getElementById('spectatorBadge').textContent = `${spectatorCount} Watching`;
      },
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
