import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderAuctionStage, renderBidFeedPanel, renderTeamListPanel } from '../components.js';
import { connectRoomSocket } from '../socket.js';
import { formatLakhs, getRoomCodeFromPath, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'captain-live', roomCode, user });

  if (!user || user.role !== 'captain') {
    showToast('Captain login required to place live bids.', 'error');
    window.location.href = '/captain/login';
    return;
  }

  document.getElementById('captainTeamBadge').textContent = user.teamName || 'CAPTAIN';
  document.getElementById('mySquadLink').href = `/auction/${roomCode}/squad/${user.teamId}`;

  document.querySelectorAll('[data-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.toggle).classList.toggle('collapsed');
    });
  });

  let latestState = null;
  let gavelBanner = null;
  let serverOffsetMs = 0;
  let socketClient = null;
  let bidInFlight = false;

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
    document.getElementById('roomTitleBar').textContent = state.room.roomName;
    document.getElementById('teamCountLabel').textContent = String(state.teams.length);

    const myTeam = state.teams.find((t) => t.id === user.teamId);
    if (myTeam) {
      document.getElementById('myPurseText').textContent = formatLakhs(myTeam.remainingPurseLakhs);
    }

    renderTeamListPanel(document.getElementById('teamsPanelBody'), state, { myTeamId: user.teamId });
    renderBidFeedPanel(document.getElementById('bidFeedBody'), state);
    renderAuctionStage(document.getElementById('auctionStage'), state, {
      gavelBanner,
      remainingSeconds: calcRemainingSeconds(state),
    });
    updateBidControls(state, myTeam);
  }

  function updateBidControls(state, myTeam) {
    const minBtn = document.getElementById('bidMinBtn');
    const p25Btn = document.getElementById('bidPlus25Btn');
    const p50Btn = document.getElementById('bidPlus50Btn');
    const p1CrBtn = document.getElementById('bidPlus1CrBtn');
    const minLabel = document.getElementById('minNextBidLabel');
    const hint = document.getElementById('bidStatusHint');

    if (!state.currentPlayer || state.room.auctionStatus !== 'live' || !myTeam) {
      minLabel.textContent = '-';
      hint.textContent = state.room.auctionStatus === 'paused' ? 'Auction paused by host' : 'Waiting for active bidding round';
      [minBtn, p25Btn, p50Btn, p1CrBtn].forEach((b) => { b.disabled = true; });
      return;
    }

    const minBid = state.currentPlayer.minNextBidLakhs;
    minLabel.textContent = formatLakhs(minBid);

    const isLeading = state.room.currentLeadingTeamId === myTeam.id;
    const rem = myTeam.remainingPurseLakhs;
    const baseRef = state.room.currentHighestBidLakhs || state.currentPlayer.basePriceLakhs;

    const amt25 = Math.max(minBid, baseRef + 25);
    const amt50 = Math.max(minBid, baseRef + 50);
    const amt100 = Math.max(minBid, baseRef + 100);

    minBtn.textContent = `BID ${formatLakhs(minBid)}`;
    p25Btn.textContent = `BID ${formatLakhs(amt25)}`;
    p50Btn.textContent = `BID ${formatLakhs(amt50)}`;
    p1CrBtn.textContent = `BID ${formatLakhs(amt100)}`;

    minBtn.dataset.amount = minBid;
    p25Btn.dataset.amount = amt25;
    p50Btn.dataset.amount = amt50;
    p1CrBtn.dataset.amount = amt100;

    if (isLeading) {
      hint.textContent = 'Your team currently holds the highest bid!';
      [minBtn, p25Btn, p50Btn, p1CrBtn].forEach((b) => { b.disabled = true; });
      return;
    }

    if (rem < minBid) {
      hint.textContent = `Insufficient remaining purse (${formatLakhs(rem)})`;
      [minBtn, p25Btn, p50Btn, p1CrBtn].forEach((b) => { b.disabled = true; });
      return;
    }

    hint.textContent = 'Click to bid before timer hits 0';
    minBtn.disabled = bidInFlight || rem < minBid;
    p25Btn.disabled = bidInFlight || rem < amt25;
    p50Btn.disabled = bidInFlight || rem < amt50;
    p1CrBtn.disabled = bidInFlight || rem < amt100;
  }

  async function submitBid(amountLakhs) {
    if (bidInFlight) return;
    bidInFlight = true;
    try {
      if (socketClient) {
        const nextState = await socketClient.placeBid(amountLakhs);
        renderAll(nextState);
      } else {
        const res = await apiRequest(`/api/captain/rooms/${roomCode}/bid`, {
          method: 'POST',
          body: { bidAmountLakhs: amountLakhs },
          roomCode,
        });
        renderAll(res.state);
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      bidInFlight = false;
      if (latestState) {
        const myTeam = latestState.teams.find((t) => t.id === user.teamId);
        updateBidControls(latestState, myTeam);
      }
    }
  }

  ['bidMinBtn', 'bidPlus25Btn', 'bidPlus50Btn', 'bidPlus1CrBtn'].forEach((id) => {
    document.getElementById(id).addEventListener('click', (e) => {
      const amt = Number(e.currentTarget.dataset.amount);
      if (amt) submitBid(amt);
    });
  });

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
    socketClient = connectRoomSocket({
      roomCode,
      mode: 'captain',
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
      onError: (msg) => showToast(msg, 'error'),
    });
  } catch (err) {
    showToast(err.message, 'error');
  }
}

init();
