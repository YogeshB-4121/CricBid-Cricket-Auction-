import { apiRequest } from '../api.js';
import { resolveCurrentSession } from '../auth.js';
import { renderTeamCrest } from '../components.js';
import { copyText, escapeHtml, formatLakhs, getRoomCodeFromPath, refreshIcons, renderNavbar, showToast } from '../ui.js';

const PRESET_TEAMS = [
  { teamName: 'Royal Challengers Bengaluru', color: '#dc2626' },
  { teamName: 'Chennai Super Kings', color: '#eab308' },
  { teamName: 'Mumbai Indians', color: '#2563eb' },
  { teamName: 'Kolkata Knight Riders', color: '#7c3aed' },
  { teamName: 'Gujarat Titans', color: '#0ea5e9' },
  { teamName: 'Rajasthan Royals', color: '#ec4899' },
  { teamName: 'Sunrisers Hyderabad', color: '#f97316' },
  { teamName: 'Delhi Capitals', color: '#3b82f6' },
  { teamName: 'Punjab Kings', color: '#ef4444' },
  { teamName: 'Lucknow Super Giants', color: '#14b8a6' },
];

function makeUniqueCredential(index) {
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CAP${index}-${rand}`;
}

async function init() {
  const roomCode = getRoomCodeFromPath();
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'teams-setup', roomCode, user });

  if (!user || user.role !== 'host') {
    showToast('Please sign in as the Host of this room to configure teams.', 'error');
  }

  document.getElementById('changeCountLink').href = `/setup/${roomCode}/teams-count`;
  document.getElementById('goToPoolBtn').href = `/auction/${roomCode}/host/pool`;

  let teamsState = [];
  let roomInfo = null;

  try {
    const data = await apiRequest(`/api/rooms/${roomCode}`, { roomCode });
    roomInfo = data.room;
    document.getElementById('roomHeader').textContent = `${roomInfo.roomName} — Team & Captain Setup`;

    if (roomInfo.teamsConfirmed) {
      showConfirmedSection(data.teams);
      return;
    }

    if (data.teams && data.teams.length > 0) {
      teamsState = data.teams.map((t, i) => ({
        id: t.id,
        teamName: t.teamName,
        captainName: t.captainName,
        captainUsername: t.captainUsername || `captain${i + 1}`,
        captainCredential: '',
        teamColor: t.teamColor || '#10b981',
        teamLogoUrl: t.teamLogoUrl || '',
        hasSavedCredential: true,
      }));
    } else {
      const count = roomInfo.numberOfTeams || 4;
      for (let i = 0; i < count; i += 1) {
        const preset = PRESET_TEAMS[i] || { teamName: `Franchise ${i + 1}`, color: '#10b981' };
        teamsState.push({
          id: null,
          teamName: preset.teamName,
          captainName: `Captain ${i + 1}`,
          captainUsername: `captain${i + 1}`,
          captainCredential: makeUniqueCredential(i + 1),
          teamColor: preset.color,
          teamLogoUrl: '',
          hasSavedCredential: false,
        });
      }
    }
    renderTeamForms();
  } catch (err) {
    showToast(err.message, 'error');
  }

  function renderTeamForms() {
    const list = document.getElementById('teamsFormList');
    list.innerHTML = teamsState
      .map(
        (t, idx) => `
        <div class="card" data-idx="${idx}">
          <div class="flex items-center justify-between gap-sm mb-md">
            <div class="flex items-center gap-sm">
              <span class="badge badge-gold">Team #${idx + 1}</span>
              <span class="badge badge-live">₹100 Cr Purse</span>
            </div>
            <button type="button" class="btn btn-sm btn-danger remove-team-btn" data-idx="${idx}" ${teamsState.length <= 2 ? 'disabled' : ''}>
              <i data-lucide="trash-2" style="width:14px;height:14px;"></i> Remove
            </button>
          </div>

          <div class="grid-2">
            <div class="form-group">
              <label class="form-label">Team Name</label>
              <input class="form-input team-field" data-field="teamName" data-idx="${idx}" value="${escapeHtml(t.teamName)}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Captain Name</label>
              <input class="form-input team-field" data-field="captainName" data-idx="${idx}" value="${escapeHtml(t.captainName)}" required />
            </div>
          </div>

          <div class="grid-2 mt-sm">
            <div class="form-group">
              <label class="form-label">Captain Username</label>
              <input class="form-input mono team-field" data-field="captainUsername" data-idx="${idx}" value="${escapeHtml(t.captainUsername)}" required />
            </div>
            <div class="form-group">
              <label class="form-label">Captain Credential ${t.hasSavedCredential ? '(leave blank to keep)' : ''}</label>
              <input type="text" class="form-input mono team-field" data-field="captainCredential" data-idx="${idx}" value="${escapeHtml(t.captainCredential)}" placeholder="${t.hasSavedCredential ? 'Saved (optional change)' : 'Min 4 chars'}" />
            </div>
          </div>

          <div class="grid-2 mt-sm items-center">
            <div class="form-group">
              <label class="form-label">Team Color</label>
              <div class="flex items-center gap-sm">
                <input type="color" class="team-field" data-field="teamColor" data-idx="${idx}" value="${escapeHtml(t.teamColor)}" style="width:46px;height:38px;border:none;background:transparent;cursor:pointer;" />
                <span class="mono text-muted" style="font-size:0.84rem;">${escapeHtml(t.teamColor)}</span>
              </div>
            </div>
            <div class="form-group">
              <label class="form-label">Team Logo (Optional PNG/JPG/WEBP)</label>
              <input type="file" accept="image/png,image/jpeg,image/webp" class="form-input logo-upload-input" data-idx="${idx}" style="padding:7px;" />
              ${t.teamLogoUrl ? `<span class="text-emerald" style="font-size:0.78rem;">Logo uploaded</span>` : ''}
            </div>
          </div>
        </div>
      `
      )
      .join('');
    refreshIcons();
  }

  document.getElementById('teamsFormList').addEventListener('input', (e) => {
    const el = e.target.closest('.team-field');
    if (!el) return;
    const idx = Number(el.dataset.idx);
    teamsState[idx][el.dataset.field] = el.value;
  });

  document.getElementById('teamsFormList').addEventListener('change', async (e) => {
    const fileInput = e.target.closest('.logo-upload-input');
    if (!fileInput || !fileInput.files[0]) return;
    const idx = Number(fileInput.dataset.idx);
    const fd = new FormData();
    fd.append('image', fileInput.files[0]);
    try {
      const res = await apiRequest(`/api/rooms/${roomCode}/upload-logo`, {
        method: 'POST',
        body: fd,
        isFormData: true,
        roomCode,
      });
      teamsState[idx].teamLogoUrl = res.url;
      showToast(`Logo uploaded for Team #${idx + 1}`, 'success');
      renderTeamForms();
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('teamsFormList').addEventListener('click', (e) => {
    const btn = e.target.closest('.remove-team-btn');
    if (!btn) return;
    if (teamsState.length <= 2) return;
    teamsState.splice(Number(btn.dataset.idx), 1);
    renderTeamForms();
  });

  document.getElementById('addTeamBtn').addEventListener('click', () => {
    if (teamsState.length >= 20) {
      showToast('Maximum 20 teams allowed.', 'error');
      return;
    }
    const idx = teamsState.length;
    const preset = PRESET_TEAMS[idx] || { teamName: `Franchise ${idx + 1}`, color: '#10b981' };
    teamsState.push({
      id: null,
      teamName: preset.teamName,
      captainName: `Captain ${idx + 1}`,
      captainUsername: `captain${idx + 1}`,
      captainCredential: makeUniqueCredential(idx + 1),
      teamColor: preset.color,
      teamLogoUrl: '',
      hasSavedCredential: false,
    });
    renderTeamForms();
  });

  document.getElementById('previewTeamsBtn').addEventListener('click', async () => {
    try {
      const res = await apiRequest(`/api/rooms/${roomCode}/teams`, {
        method: 'PUT',
        body: { teams: teamsState },
        roomCode,
      });
      teamsState = res.teams.map((t) => ({ ...t, captainCredential: '', hasSavedCredential: true }));
      renderPreview(res.teams);
      document.getElementById('setupEditorSection').classList.add('hidden');
      document.getElementById('previewSection').classList.remove('hidden');
      showToast('Teams saved! Review and confirm to continue.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('backToEditBtn').addEventListener('click', () => {
    document.getElementById('previewSection').classList.add('hidden');
    document.getElementById('setupEditorSection').classList.remove('hidden');
    renderTeamForms();
  });

  document.getElementById('confirmTeamsBtn').addEventListener('click', async () => {
    try {
      const res = await apiRequest(`/api/rooms/${roomCode}/confirm-teams`, {
        method: 'POST',
        roomCode,
      });
      showToast('Teams confirmed! Proceed to register players and set base prices.', 'success');
      showConfirmedSection(res.teams);
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  function renderPreview(savedTeams) {
    const grid = document.getElementById('previewGrid');
    grid.innerHTML = savedTeams
      .map(
        (t) => `
        <div class="stat-tile">
          <div class="flex items-center gap-sm">
            ${renderTeamCrest(t, 44)}
            <div>
              <div style="font-weight:800;">${escapeHtml(t.teamName)}</div>
              <div class="text-muted" style="font-size:0.82rem;">Captain: ${escapeHtml(t.captainName)}</div>
            </div>
          </div>
          <div class="flex justify-between items-center mt-md">
            <span class="mono text-muted" style="font-size:0.8rem;">@${escapeHtml(t.captainUsername)}</span>
            <span class="mono text-emerald" style="font-weight:800;">${formatLakhs(t.startingPurseLakhs)}</span>
          </div>
        </div>
      `
      )
      .join('');
    refreshIcons();
  }

  function showConfirmedSection(confirmedTeams) {
    document.getElementById('setupEditorSection').classList.add('hidden');
    document.getElementById('previewSection').classList.add('hidden');
    document.getElementById('confirmedLinksSection').classList.remove('hidden');

    const list = document.getElementById('captainInvitesList');
    list.innerHTML = confirmedTeams
      .map(
        (t) => `
          <div class="stat-tile">
            <div class="flex items-center justify-between gap-sm">
              <div class="flex items-center gap-sm">
                ${renderTeamCrest(t, 40)}
                <div>
                  <div style="font-weight:800;">${escapeHtml(t.teamName)}</div>
                  <div class="text-muted" style="font-size:0.82rem;">${escapeHtml(t.captainName)} (@${escapeHtml(t.captainUsername || '')})</div>
                </div>
              </div>
              <span class="mono text-emerald" style="font-weight:800;">₹100 Cr</span>
            </div>
            <div class="text-muted mt-sm" style="font-size:0.8rem;">
              Captains sign in at <strong>/captain/login</strong> using their unique Captain Access Credential.
            </div>
          </div>
        `
      )
      .join('');

    document.getElementById('copySpectatorBtn').addEventListener('click', () => {
      copyText(`${window.location.origin}/auction/${roomCode}/watch`, 'Live Spectator link');
    });

    refreshIcons();
  }
}

init();
