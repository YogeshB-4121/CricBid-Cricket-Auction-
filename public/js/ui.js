export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatLakhs(lakhs) {
  const n = Number(lakhs || 0);
  if (n >= 100) {
    const cr = n / 100;
    const formatted = Number.isInteger(cr) ? String(cr) : cr.toFixed(2).replace(/\.?0+$/, '');
    return `₹${formatted} Cr`;
  }
  return `₹${n} Lakhs`;
}

export function getRoomCodeFromPath() {
  const match = window.location.pathname.match(/\/(?:auction|setup)\/([A-Za-z0-9]+)/i);
  if (match) return match[1].toUpperCase();
  const params = new URLSearchParams(window.location.search);
  const qCode = params.get('room');
  return qCode ? qCode.trim().toUpperCase() : '';
}

export function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

let toastRoot = null;
function ensureToastRoot() {
  if (!toastRoot) {
    toastRoot = document.createElement('div');
    toastRoot.className = 'toast-container';
    document.body.appendChild(toastRoot);
  }
  return toastRoot;
}

export function showToast(message, type = 'info', durationMs = 3600) {
  const root = ensureToastRoot();
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  const iconName = type === 'success' ? 'check-circle-2' : type === 'error' ? 'alert-triangle' : 'sparkles';
  const iconColor = type === 'success' ? 'var(--emerald-bright)' : type === 'error' ? '#fca5a5' : 'var(--gold-light)';
  el.innerHTML = `
    <i data-lucide="${iconName}" style="width:18px;height:18px;color:${iconColor};flex-shrink:0;margin-top:2px;"></i>
    <div style="flex:1;">${escapeHtml(message)}</div>
  `;
  root.appendChild(el);
  refreshIcons();
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, durationMs);
}

export function confirmDialog({ title, message, confirmLabel = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop';
    backdrop.innerHTML = `
      <div class="modal-card animate-in">
        <h3 style="margin:0 0 8px;font-size:1.18rem;">${escapeHtml(title)}</h3>
        <p class="text-muted" style="margin:0 0 20px;">${escapeHtml(message)}</p>
        <div class="flex justify-between gap-sm" style="justify-content:flex-end;">
          <button class="btn btn-outline" data-action="cancel">Cancel</button>
          <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="ok">${escapeHtml(confirmLabel)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(backdrop);

    const cleanup = (val) => {
      backdrop.remove();
      resolve(val);
    };

    backdrop.querySelector('[data-action="cancel"]').addEventListener('click', () => cleanup(false));
    backdrop.querySelector('[data-action="ok"]').addEventListener('click', () => cleanup(true));
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanup(false);
    });
  });
}

export async function copyText(text, label = 'Link') {
  try {
    await navigator.clipboard.writeText(text);
    showToast(`${label} copied to clipboard!`, 'success');
    return true;
  } catch {
    showToast(`Copy manually: ${text}`, 'info', 5500);
    return false;
  }
}

export function getShareUrls(targetUrl, text) {
  const u = encodeURIComponent(targetUrl);
  const t = encodeURIComponent(text);
  return {
    whatsapp: `https://wa.me/?text=${t}%20${u}`,
    telegram: `https://t.me/share/url?url=${u}&text=${t}`,
  };
}

export function renderNavbar({ active = '', roomCode = '', user = null } = {}) {
  const nav = document.getElementById('navbar');
  if (!nav) return;

  const codeBadge = roomCode
    ? `<span class="badge badge-gold mono">ROOM ${escapeHtml(roomCode)}</span>`
    : '';

  const roleBadge = user
    ? `<span class="badge badge-live">${escapeHtml(user.role === 'host' ? 'Host' : `Captain • ${user.teamName || ''}`)}</span>`
    : '';

  let contextLinks = '';
  if (roomCode) {
    if (user && user.role === 'host') {
      contextLinks += `
        <a href="/auction/${roomCode}/host/pool" class="btn btn-sm ${active === 'pool' ? 'btn-primary' : 'btn-outline'}">Player Pool</a>
        <a href="/auction/${roomCode}/lobby" class="btn btn-sm ${active === 'lobby' ? 'btn-primary' : 'btn-outline'}">Lobby</a>
        <a href="/auction/${roomCode}/host" class="btn btn-sm ${active === 'host-live' ? 'btn-gold' : 'btn-outline'}">Host Console</a>
      `;
    } else if (user && user.role === 'captain') {
      contextLinks += `
        <a href="/auction/${roomCode}/captain" class="btn btn-sm ${active === 'captain-dash' ? 'btn-primary' : 'btn-outline'}">Dashboard</a>
        <a href="/auction/${roomCode}/live" class="btn btn-sm ${active === 'captain-live' ? 'btn-gold' : 'btn-outline'}">Live Bidding</a>
      `;
    }
    contextLinks += `
      <a href="/auction/${roomCode}/watch" class="btn btn-sm ${active === 'watch' ? 'btn-primary' : 'btn-outline'}">Spectate</a>
      <a href="/auction/${roomCode}/results" class="btn btn-sm ${active === 'results' ? 'btn-primary' : 'btn-outline'}">Results</a>
    `;
  } else {
    contextLinks = `
      <a href="/create" class="btn btn-sm ${active === 'create' ? 'btn-primary' : 'btn-outline'}">Host Auction</a>
      <a href="/captain/login" class="btn btn-sm ${active === 'captain-login' ? 'btn-primary' : 'btn-outline'}">Captain Login</a>
    `;
  }

  nav.innerHTML = `
    <div class="container navbar-inner">
      <div class="flex items-center gap-sm flex-wrap" style="min-width:0;">
        <a href="/" class="brand">
          <img src="/assets/cricbid-logo.jpg" alt="CricBid Logo" class="brand-logo-img" />
          <span>CricBid <span class="brand-accent">Arena</span></span>
        </a>
        ${codeBadge}
        ${roleBadge}
      </div>
      <div class="nav-links">
        ${contextLinks}
      </div>
    </div>
  `;
  refreshIcons();
}
