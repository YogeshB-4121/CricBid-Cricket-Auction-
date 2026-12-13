import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderPlayerAvatar, renderRoleBadge } from '../components.js';
import { confirmDialog, copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, getShareUrls, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'pool', roomCode, user });

  if (!user || user.role !== 'host') {
    showToast('Host authentication required.', 'error');
    window.location.href = '/';
    return;
  }

  let poolData = null;

  const spectatorUrl = `${window.location.origin}/auction/${roomCode}/watch`;
  const share = getShareUrls(spectatorUrl, `Watch the live cricket auction for Room ${roomCode} on CricBid Arena!`);
  document.getElementById('waShareBtn').href = share.whatsapp;
  document.getElementById('tgShareBtn').href = share.telegram;

  document.getElementById('genSpectatorBtn').addEventListener('click', () => {
    const input = document.getElementById('spectatorUrlInput');
    input.value = spectatorUrl;
    input.classList.remove('hidden');
    showToast('Live spectator link generated!', 'success');
  });

  document.getElementById('copySpectatorBtn').addEventListener('click', () => {
    copyText(spectatorUrl, 'Live Spectator link');
  });

  // Role selector & base price presets
  const roleInput = document.getElementById('playerRole');
  const roleSelector = document.getElementById('roleSelector');

  function setRole(role) {
    roleInput.value = role;
    roleSelector.querySelectorAll('.role-option').forEach((btn) => {
      btn.classList.toggle('selected', btn.dataset.role === role);
    });
  }

  roleSelector.addEventListener('click', (e) => {
    const btn = e.target.closest('.role-option');
    if (btn) setRole(btn.dataset.role);
  });

  document.querySelectorAll('.price-preset').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('basePriceLakhs').value = btn.dataset.price;
    });
  });

  document.getElementById('playerPhoto').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('image', file);
    document.getElementById('photoStatus').textContent = 'Uploading photo...';
    try {
      const res = await apiRequest(`/api/host/rooms/${roomCode}/upload-photo`, {
        method: 'POST',
        body: fd,
        isFormData: true,
        roomCode,
      });
      document.getElementById('photoUrl').value = res.url;
      document.getElementById('photoStatus').textContent = 'Photo uploaded cleanly!';
      showToast('Player photo uploaded.', 'success');
    } catch (err) {
      document.getElementById('photoStatus').textContent = err.message;
      showToast(err.message, 'error');
    }
  });

  function resetPlayerForm() {
    document.getElementById('editingPlayerId').value = '';
    document.getElementById('playerName').value = '';
    document.getElementById('basePriceLakhs').value = '100';
    document.getElementById('nationality').value = '';
    document.getElementById('age').value = '';
    document.getElementById('description').value = '';
    document.getElementById('photoUrl').value = '';
    document.getElementById('playerPhoto').value = '';
    document.getElementById('photoStatus').textContent = 'PNG/JPG/WEBP max 2MB';
    document.getElementById('formTitle').textContent = 'Register Player & Base Price';
    document.getElementById('savePlayerBtn').textContent = 'Add Player to Pool';
    document.getElementById('cancelEditBtn').classList.add('hidden');
    setRole('Batter');
  }

  document.getElementById('cancelEditBtn').addEventListener('click', resetPlayerForm);

  document.getElementById('hostPlayerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const editingId = document.getElementById('editingPlayerId').value;
    const payload = {
      playerName: document.getElementById('playerName').value.trim(),
      role: roleInput.value,
      basePriceLakhs: Number(document.getElementById('basePriceLakhs').value),
      nationality: document.getElementById('nationality').value.trim() || null,
      age: document.getElementById('age').value ? Number(document.getElementById('age').value) : null,
      description: document.getElementById('description').value.trim() || null,
      photoUrl: document.getElementById('photoUrl').value || null,
    };

    try {
      if (editingId) {
        await apiRequest(`/api/host/rooms/${roomCode}/players/${editingId}`, {
          method: 'PUT',
          body: payload,
          roomCode,
        });
        showToast('Player updated!', 'success');
      } else {
        await apiRequest(`/api/host/rooms/${roomCode}/players`, {
          method: 'POST',
          body: payload,
          roomCode,
        });
        showToast(`${payload.playerName} added to auction pool!`, 'success');
      }
      resetPlayerForm();
      await loadPool();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  async function loadPool() {
    poolData = await apiRequest(`/api/host/rooms/${roomCode}/pool`, { roomCode });
    const { room, stats } = poolData;
    const locked = Boolean(room.registration_locked);
    document.getElementById('poolTitle').textContent = `${room.room_name} — Host Player Pool`;
    document.getElementById('toggleLockBtn').textContent = locked ? 'Reopen Registration' : 'Lock Pool';
    document.getElementById('lockBadge').textContent = locked ? 'Pool Locked' : 'Registration Open';
    document.getElementById('lockBadge').className = `badge ${locked ? 'badge-danger' : 'badge-live'}`;
    document.getElementById('savePlayerBtn').disabled = locked;

    document.getElementById('poolStatsGrid').innerHTML = `
      <div class="stat-tile"><div class="stat-label">Total Players</div><div class="stat-value mono">${stats.total}</div></div>
      <div class="stat-tile"><div class="stat-label">Batters / WK</div><div class="stat-value mono">${stats.batters} / ${stats.wicketkeepers}</div></div>
      <div class="stat-tile"><div class="stat-label">Bowlers / All-Rounders</div><div class="stat-value mono">${stats.bowlers} / ${stats.allRounders}</div></div>
      <div class="stat-tile"><div class="stat-label">Pending / Sold / Unsold</div><div class="stat-value mono text-emerald">${stats.pending} / ${stats.sold} / ${stats.unsold}</div></div>
    `;
    renderTable();
  }

  function renderTable() {
    if (!poolData) return;
    const q = document.getElementById('poolSearch').value.trim().toLowerCase();
    const role = document.getElementById('poolRoleFilter').value;
    const status = document.getElementById('poolStatusFilter').value;
    const sort = document.getElementById('poolSort').value;
    const locked = Boolean(poolData.room.registration_locked);

    let list = poolData.players.filter((p) => {
      if (q && !p.playerName.toLowerCase().includes(q)) return false;
      if (role && p.role !== role) return false;
      if (status && p.auctionStatus !== status) return false;
      return true;
    });

    if (sort === 'price-desc') list = [...list].sort((a, b) => b.basePriceLakhs - a.basePriceLakhs);
    else if (sort === 'price-asc') list = [...list].sort((a, b) => a.basePriceLakhs - b.basePriceLakhs);

    const tbody = document.getElementById('poolTableBody');
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-muted">No players added yet. Use the form above to register players and set base prices.</td></tr>';
      return;
    }

    tbody.innerHTML = list
      .map(
        (p) => `
        <tr>
          <td class="mono text-muted">${p.auctionOrder || '-'}</td>
          <td>
            <div class="flex items-center gap-sm">
              ${renderPlayerAvatar(p, 40)}
              <div>
                <div style="font-weight:700;">${escapeHtml(p.playerName)}</div>
                <div class="text-muted" style="font-size:0.78rem;">${escapeHtml(p.nationality || '')}${p.age ? ` • Age ${p.age}` : ''}</div>
              </div>
            </div>
          </td>
          <td>${renderRoleBadge(p.role)}</td>
          <td class="mono text-gold" style="font-weight:700;">${formatLakhs(p.basePriceLakhs)}</td>
          <td>
            <span class="badge ${p.auctionStatus === 'sold' ? 'badge-live' : p.auctionStatus === 'unsold' ? 'badge-danger' : 'badge-neutral'}">
              ${escapeHtml(p.auctionStatus)}
            </span>
          </td>
          <td>
            <div class="flex flex-wrap gap-sm">
              ${p.auctionStatus === 'pending'
                ? `<button type="button" class="btn btn-sm btn-outline send-stage-btn" data-id="${p.id}">On Stage</button>`
                : p.auctionStatus === 'unsold'
                  ? `<button type="button" class="btn btn-sm btn-gold reauction-btn" data-id="${p.id}">Re-Auction</button>`
                  : `<span class="text-muted" style="font-size:0.8rem;">${escapeHtml(p.soldToTeamName || '-')}</span>`}
              ${p.auctionStatus !== 'sold' && p.auctionStatus !== 'live'
                ? `<button type="button" class="btn btn-sm btn-outline edit-player-btn" data-id="${p.id}" ${locked ? 'disabled' : ''}>Edit</button>
                   <button type="button" class="btn btn-sm btn-danger delete-player-btn" data-id="${p.id}" ${locked ? 'disabled' : ''}>Delete</button>`
                : ''}
            </div>
          </td>
        </tr>
      `
      )
      .join('');
    refreshIcons();
  }

  ['poolSearch', 'poolRoleFilter', 'poolStatusFilter', 'poolSort'].forEach((id) => {
    document.getElementById(id).addEventListener('input', renderTable);
    document.getElementById(id).addEventListener('change', renderTable);
  });

  document.getElementById('toggleLockBtn').addEventListener('click', async () => {
    try {
      const targetLock = !poolData.room.registration_locked;
      await apiRequest(`/api/host/rooms/${roomCode}/lock-registration`, {
        method: 'POST',
        body: { locked: targetLock },
        roomCode,
      });
      showToast(targetLock ? 'Player pool locked.' : 'Player pool reopened for edits.', 'success');
      await loadPool();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('randomizeBtn').addEventListener('click', async () => {
    try {
      await apiRequest(`/api/host/rooms/${roomCode}/randomize-order`, { method: 'POST', roomCode });
      showToast('Auction order randomized!', 'success');
      await loadPool();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('openLobbyBtn').addEventListener('click', async () => {
    try {
      await apiRequest(`/api/host/rooms/${roomCode}/open-lobby`, { method: 'POST', roomCode });
      window.location.href = `/auction/${roomCode}/lobby`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('startAuctionBtn').addEventListener('click', async () => {
    try {
      await apiRequest(`/api/host/rooms/${roomCode}/auction/start`, { method: 'POST', roomCode });
      window.location.href = `/auction/${roomCode}/host`;
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('poolTableBody').addEventListener('click', async (e) => {
    const editBtn = e.target.closest('.edit-player-btn');
    if (editBtn) {
      const p = poolData.players.find((item) => item.id === editBtn.dataset.id);
      if (!p) return;
      document.getElementById('editingPlayerId').value = p.id;
      document.getElementById('playerName').value = p.playerName;
      document.getElementById('basePriceLakhs').value = p.basePriceLakhs;
      document.getElementById('nationality').value = p.nationality || '';
      document.getElementById('age').value = p.age || '';
      document.getElementById('description').value = p.description || '';
      document.getElementById('photoUrl').value = p.photoUrl || '';
      setRole(p.role);
      document.getElementById('formTitle').textContent = `Edit ${p.playerName}`;
      document.getElementById('savePlayerBtn').textContent = 'Update Player';
      document.getElementById('cancelEditBtn').classList.remove('hidden');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const delBtn = e.target.closest('.delete-player-btn');
    if (delBtn) {
      const p = poolData.players.find((item) => item.id === delBtn.dataset.id);
      if (!p) return;
      const ok = await confirmDialog({
        title: 'Delete Player',
        message: `Remove ${p.playerName} from the auction pool?`,
        confirmLabel: 'Delete',
        danger: true,
      });
      if (!ok) return;
      try {
        await apiRequest(`/api/host/rooms/${roomCode}/players/${p.id}`, {
          method: 'DELETE',
          roomCode,
        });
        showToast(`${p.playerName} removed.`, 'success');
        await loadPool();
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    const stageBtn = e.target.closest('.send-stage-btn');
    if (stageBtn) {
      try {
        await apiRequest(`/api/host/rooms/${roomCode}/auction/next-player`, {
          method: 'POST',
          body: { playerId: stageBtn.dataset.id },
          roomCode,
        });
        showToast('Player placed on auction stage!', 'success');
        window.location.href = `/auction/${roomCode}/host`;
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    const reBtn = e.target.closest('.reauction-btn');
    if (reBtn) {
      try {
        await apiRequest(`/api/host/rooms/${roomCode}/auction/reauction`, {
          method: 'POST',
          body: { playerId: reBtn.dataset.id },
          roomCode,
        });
        showToast('Player queued for re-auction!', 'success');
        await loadPool();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });

  try {
    await loadPool();
  } catch (err) {
    showToast(err.message, 'error');
  }
  refreshIcons();
}

init();
