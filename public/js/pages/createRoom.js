import { apiRequest, saveSession } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { copyText, getShareUrls, refreshIcons, renderNavbar, showToast } from '../ui.js';

async function init() {
  const user = await resolveCurrentSession();
  renderNavbar({ active: 'create', user });

  const grid = document.getElementById('teamCountGrid');
  const hidden = document.getElementById('numberOfTeams');
  const badge = document.getElementById('teamCountBadge');

  function renderCountPills(selected) {
    let html = '';
    for (let n = 2; n <= 20; n += 1) {
      html += `<button type="button" class="count-pill ${n === selected ? 'active' : ''}" data-count="${n}">${n}</button>`;
    }
    grid.innerHTML = html;
    badge.textContent = `${selected} Teams`;
    hidden.value = String(selected);
  }

  renderCountPills(4);

  grid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-count]');
    if (!btn) return;
    renderCountPills(Number(btn.dataset.count));
  });

  document.getElementById('createRoomForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById('submitCreateBtn');
    submitBtn.disabled = true;
    try {
      const data = await apiRequest('/api/rooms', {
        method: 'POST',
        body: {
          roomName: document.getElementById('roomName').value.trim(),
          hostName: document.getElementById('hostName').value.trim(),
          hostPasscode: document.getElementById('hostPasscode').value,
          numberOfTeams: Number(hidden.value),
          bidTimerSeconds: Number(document.getElementById('bidTimerSeconds').value),
          bidIncrements: document.getElementById('bidIncrements').value,
          autoConfirmOnTimer: document.getElementById('autoConfirmOnTimer').checked,
        },
      });
      saveSession(data.room.roomCode, data.token, data.user);
      showRoomCreatedModal(data.room);
    } catch (err) {
      showToast(err.message, 'error');
      submitBtn.disabled = false;
    }
  });

  function showRoomCreatedModal(room) {
    const code = room.roomCode;
    const watchUrl = `${window.location.origin}/auction/${code}/watch`;
    const shareText = `Join my CricBid Arena Cricket Auction (${room.roomName})! Room Code: ${code} • Watch Live:`;
    const shareLinks = getShareUrls(watchUrl, shareText);

    document.getElementById('modalRoomCode').textContent = code;
    document.getElementById('modalContinueBtn').href = `/setup/${code}/teams`;
    document.getElementById('modalWaBtn').href = shareLinks.whatsapp;
    document.getElementById('modalTgBtn').href = shareLinks.telegram;

    document.getElementById('modalCopyCodeBtn').onclick = () => {
      copyText(code, 'Room Code');
    };

    document.getElementById('modalShareBtn').onclick = async () => {
      if (navigator.share) {
        try {
          await navigator.share({
            title: `${room.roomName} — CricBid Arena`,
            text: `Room Code: ${code}`,
            url: watchUrl,
          });
          return;
        } catch {
          // Fallback to copying share summary
        }
      }
      copyText(`${shareText} ${watchUrl}`, 'Room invite & watch link');
    };

    document.getElementById('roomCreatedModal').classList.remove('hidden');
    refreshIcons();
  }

  refreshIcons();
}

init();
