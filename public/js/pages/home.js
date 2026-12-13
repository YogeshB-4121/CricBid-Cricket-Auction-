import { apiRequest, clearStoredSession, getStoredSession } from '../api.js';
import { loginHost, resolveCurrentSession } from '../auth.js';
import { confirmDialog, escapeHtml, refreshIcons, renderNavbar, showToast } from '../ui.js';

function promptHostPasscodeForDelete(roomCode, roomName) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card animate-in">
        <span class="badge badge-danger">DELETE AUCTION ROOM</span>
        <h3 style="margin:10px 0 6px;font-size:1.2rem;">Delete ${escapeHtml(roomName)}?</h3>
        <p class="text-muted" style="margin:0 0 16px;font-size:0.9rem;">
          Enter the Host Passcode for room <strong class="mono text-gold">${escapeHtml(roomCode)}</strong> to permanently delete this auction and its records.
        </p>
        <form id="deleteRoomPassForm" class="flex" style="flex-direction:column;gap:12px;">
          <input id="deletePasscodeInput" type="password" class="form-input" placeholder="Enter host passcode" required />
          <div class="flex gap-sm" style="justify-content:flex-end;">
            <button type="button" class="btn btn-outline" data-action="cancel">Cancel</button>
            <button type="submit" class="btn btn-danger">Delete Room</button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);

    const cleanup = (val) => {
      backdrop.remove();
      resolve(val);
    };

    backdrop.querySelector('[data-action="cancel"]').addEventListener('click', () => cleanup(null));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(null);
    });
    backdrop.querySelector('#deleteRoomPassForm').addEventListener('submit', (e) => {
      e.preventDefault();
      cleanup(backdrop.querySelector('#deletePasscodeInput').value);
    });
  });
}

async function init() {
  const user = await resolveCurrentSession();
  renderNavbar({ active: 'home', user });

  document.getElementById('watchRoomForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = document.getElementById('watchRoomCode').value.trim().toUpperCase();
    if (code) window.location.href = `/auction/${encodeURIComponent(code)}/watch`;
  });

  document.getElementById('hostLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const roomCode = document.getElementById('hostRoomCode').value.trim().toUpperCase();
    const passcode = document.getElementById('hostPasscode').value;
    try {
      await loginHost(roomCode, passcode);
      showToast('Host authenticated!', 'success');
      const info = await apiRequest(`/api/rooms/${encodeURIComponent(roomCode)}`, { roomCode });
      if (!info.room.teamsConfirmed) {
        window.location.href = `/setup/${roomCode}/teams`;
      } else if (['live', 'paused'].includes(info.room.auctionStatus)) {
        window.location.href = `/auction/${roomCode}/host`;
      } else if (info.room.auctionStatus === 'completed') {
        window.location.href = `/auction/${roomCode}/results`;
      } else {
        window.location.href = `/auction/${roomCode}/host/pool`;
      }
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  const container = document.getElementById('recentRoomsList');

  async function loadRecentRooms() {
    try {
      const { rooms } = await apiRequest('/api/rooms/recent');
      if (!rooms || rooms.length === 0) {
        container.innerHTML = '<div class="text-muted">No auction rooms created yet. Click "Create Auction Room" to host the first one!</div>';
        return;
      }
      container.innerHTML = rooms
        .map(
          (r) => `
          <div class="stat-tile">
            <div class="flex items-center justify-between gap-sm">
              <span class="badge badge-gold mono">${escapeHtml(r.roomCode)}</span>
              <span class="badge ${r.auctionStatus === 'live' ? 'badge-live' : 'badge-neutral'}">${escapeHtml(r.auctionStatus)}</span>
            </div>
            <div style="font-weight:800;font-size:1.05rem;margin:10px 0 4px;">${escapeHtml(r.roomName)}</div>
            <div class="text-muted" style="font-size:0.82rem;">Host: ${escapeHtml(r.hostName)} • ${r.numberOfTeams} Teams</div>
            <div class="flex flex-wrap gap-sm mt-md">
              <a href="/auction/${escapeHtml(r.roomCode)}/watch" class="btn btn-sm btn-outline" style="flex:1;">Spectate</a>
              <a href="/auction/${escapeHtml(r.roomCode)}/results" class="btn btn-sm btn-secondary" style="flex:1;">Results</a>
              <button type="button" class="btn btn-sm btn-danger delete-room-btn" data-code="${escapeHtml(r.roomCode)}" data-name="${escapeHtml(r.roomName)}" title="Delete Auction Room">
                <i data-lucide="trash-2" style="width:14px;height:14px;"></i> Delete
              </button>
            </div>
          </div>
        `
        )
        .join('');
      refreshIcons();
    } catch (err) {
      container.innerHTML = `<div class="text-crimson">${escapeHtml(err.message)}</div>`;
    }
  }

  container.addEventListener('click', async (e) => {
    const btn = e.target.closest('.delete-room-btn');
    if (!btn) return;
    const roomCode = btn.dataset.code;
    const roomName = btn.dataset.name;

    const session = getStoredSession(roomCode);
    const isHostForRoom = session && session.user && session.user.role === 'host' && session.user.roomCode === roomCode;

    let body = {};
    if (isHostForRoom) {
      const ok = await confirmDialog({
        title: `Delete ${roomName}?`,
        message: `Permanently delete auction room ${roomCode} and all its teams, players, bids, and results?`,
        confirmLabel: 'Delete Room',
        danger: true,
      });
      if (!ok) return;
    } else {
      const passcode = await promptHostPasscodeForDelete(roomCode, roomName);
      if (!passcode) return;
      body = { passcode };
    }

    try {
      await apiRequest(`/api/rooms/${encodeURIComponent(roomCode)}`, {
        method: 'DELETE',
        body,
        roomCode,
      });
      clearStoredSession(roomCode);
      showToast(`Auction room ${roomCode} deleted.`, 'success');
      await loadRecentRooms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  await loadRecentRooms();
}

init();
