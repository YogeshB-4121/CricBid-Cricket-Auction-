import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderAuctionStage, renderBidFeedPanel, renderTeamListPanel } from '../components.js';
import { connectRoomSocket } from '../socket.js';
import { confirmDialog, copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'host-live', roomCode, user });

  if (!user || user.role !== 'host') {
    showToast('Host login required to access Host Live Console.', 'error');
    window.location.href = '/';
    return;
  }

  document.getElementById('poolLink').href = `/auction/${roomCode}/host/pool`;
  document.getElementById('copySpecBtn').addEventListener('click', () => {
    copyText(`${window.location.origin}/auction/${roomCode}/watch`, 'Live Spectator link');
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
    const diff = new Date(state.room.timerEndsAt).getTime() - nowAdjusted;
    return Math.max(0, Math.ceil(diff / 1000));
  }

  function renderAll(state) {
    latestState = state;
    if (state.room.serverNow) {
      serverOffsetMs = new Date(state.room.serverNow).getTime() - Date.now();
    }
    document.getElementById('roomTitleBar').textContent = state.room.roomName;
    document.getElementById('spectatorBadge').textContent = `${state.spectatorCount || 0} Spectators`;
    document.getElementById('teamCountLabel').textContent = String(state.teams.length);

    renderTeamListPanel(document.getElementById('teamsPanelBody'), state);
    renderBidFeedPanel(document.getElementById('bidFeedBody'), state);
    renderAuctionStage(document.getElementById('auctionStage'), state, {
      gavelBanner,
      remainingSeconds: calcRemainingSeconds(state),
      isHost: true,
    });
    const stageReBtn = document.getElementById('stageReauctionAllBtn');
    if (stageReBtn) {
      stageReBtn.addEventListener('click', () => hostPost('auction/reauction-all'));
    }
    const stageEndBtn = document.getElementById('stageEndAuctionBtn');
    if (stageEndBtn) {
      stageEndBtn.addEventListener('click', () => document.getElementById('endAuctionBtn').click());
    }
    renderHostQueue(state);
    updateButtons(state);
  }

  function renderHostQueue(state) {
    const el = document.getElementById('hostQueueList');
    const pending = state.queuedPlayers || [];
    const unsold = state.unsoldPlayers || [];
    let html = '';
    pending.slice(0, 8).forEach((p) => {
      html += `
        <div class="stat-tile flex items-center justify-between gap-sm" style="padding:8px 10px;">
          <div style="min-width:0;">
            <div style="font-weight:700;font-size:0.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.playerName)}</div>
            <div class="text-muted" style="font-size:0.74rem;">${escapeHtml(p.role)} • ${formatLakhs(p.basePriceLakhs)}</div>
          </div>
          <button type="button" class="btn btn-sm btn-outline pick-player-btn" data-id="${p.id}">On Stage</button>
        </div>
      `;
    });
    if (unsold.length > 0) {
      html += `
        <div class="flex items-center justify-between gap-sm mt-sm">
          <div class="stat-label">Unsold Pool (${unsold.length})</div>
          <button type="button" class="btn btn-sm btn-gold" id="queueReauctionAllBtn">Resend All</button>
        </div>
      `;
      unsold.forEach((p) => {
        html += `
          <div class="stat-tile flex items-center justify-between gap-sm" style="padding:8px 10px;">
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:0.84rem;">${escapeHtml(p.playerName)}</div>
              <div class="text-muted" style="font-size:0.74rem;">${escapeHtml(p.role)}</div>
            </div>
            <button type="button" class="btn btn-sm btn-gold reauction-btn" data-id="${p.id}">Re-Auction</button>
          </div>
        `;
      });
    }
    el.innerHTML = html || '<div class="text-muted" style="font-size:0.82rem;">Queue empty.</div>';
    refreshIcons();
  }

  function updateButtons(state) {
    const status = state.room.auctionStatus;
    const hasPlayer = Boolean(state.currentPlayer);
    const hasBid = Boolean(state.room.currentLeadingTeamId);
    document.getElementById('startBtn').disabled = status === 'live' || status === 'completed';
    document.getElementById('pauseBtn').disabled = status !== 'live';
    document.getElementById('resumeBtn').disabled = status !== 'paused';
    document.getElementById('nextPlayerBtn').disabled = status === 'completed';
    document.getElementById('resetTimerBtn').disabled = status !== 'live' || !hasPlayer;
    document.getElementById('markSoldBtn').disabled = !hasPlayer || !hasBid || status === 'completed';
    document.getElementById('markUnsoldBtn').disabled = !hasPlayer || status === 'completed';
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

  async function hostPost(endpoint, body = {}) {
    try {
      const res = await apiRequest(`/api/host/rooms/${roomCode}/${endpoint}`, {
        method: 'POST',
        body,
        roomCode,
      });
      if (res.state) renderAll(res.state);
      return res;
    } catch (err) {
      showToast(err.message, 'error');
      return null;
    }
  }

  document.getElementById('startBtn').addEventListener('click', () => hostPost('auction/start'));
  document.getElementById('pauseBtn').addEventListener('click', () => hostPost('auction/pause'));
  document.getElementById('resumeBtn').addEventListener('click', () => hostPost('auction/resume'));
  document.getElementById('nextPlayerBtn').addEventListener('click', () => hostPost('auction/next-player'));
  document.getElementById('resetTimerBtn').addEventListener('click', () => hostPost('auction/reset-timer'));
  document.getElementById('markSoldBtn').addEventListener('click', () => hostPost('auction/sold'));
  document.getElementById('markUnsoldBtn').addEventListener('click', () => hostPost('auction/unsold'));

  document.getElementById('undoSaleBtn').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Undo Last Sale',
      message: 'Refund the winning team purse and move the last sold player back to the pending auction queue?',
      confirmLabel: 'Undo Sale',
      danger: true,
    });
    if (!ok) return;
    const res = await hostPost('auction/undo-sale');
    if (res && res.undone) {
      showToast(`Undid sale of ${res.undone.playerName}. Refunded ${formatLakhs(res.undone.refundedLakhs)}.`, 'info');
    }
  });

  document.getElementById('endAuctionBtn').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'End Auction & Generate Final Squads',
      message: 'Are you sure you want to conclude the auction? All final team squads and share links will be generated.',
      confirmLabel: 'End Auction',
      danger: true,
    });
    if (!ok) return;
    const res = await hostPost('auction/end');
    if (res) {
      window.location.href = `/auction/${roomCode}/results`;
    }
  });

  document.getElementById('hostQueueList').addEventListener('click', (e) => {
    if (e.target.closest('#queueReauctionAllBtn')) {
      hostPost('auction/reauction-all');
      return;
    }
    const pick = e.target.closest('.pick-player-btn');
    if (pick) {
      hostPost('auction/next-player', { playerId: pick.dataset.id });
      return;
    }
    const re = e.target.closest('.reauction-btn');
    if (re) {
      hostPost('auction/reauction', { playerId: re.dataset.id });
    }
  });

  try {
    const initial = await apiRequest(`/api/public/rooms/${roomCode}/state`);
    renderAll(initial);
    connectRoomSocket({
      roomCode,
      mode: 'host',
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
      onTimerExpired: (info) => {
        showToast(
          info.hasLeadingBid
            ? 'Countdown reached 0! Click MARK SOLD to confirm the sale.'
            : 'Countdown reached 0 with no bids. Click MARK UNSOLD.',
          'info'
        );
      },
      onSpectatorCount: ({ spectatorCount }) => {
        document.getElementById('spectatorBadge').textContent = `${spectatorCount} Spectators`;
      },
      onError: (msg) => showToast(msg, 'error'),
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
