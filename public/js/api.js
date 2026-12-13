import { getRoomCodeFromPath } from './ui.js';

const TOKEN_PREFIX = 'cricbid_session_';

export function saveSession(roomCode, token, user) {
  const payload = JSON.stringify({ token, user });
  if (roomCode) {
    sessionStorage.setItem(`${TOKEN_PREFIX}${String(roomCode).toUpperCase()}`, payload);
  }
  sessionStorage.setItem(`${TOKEN_PREFIX}LATEST`, payload);
}

export function getStoredSession(roomCode = '') {
  const code = (roomCode || getRoomCodeFromPath() || '').toUpperCase();
  const raw = (code && sessionStorage.getItem(`${TOKEN_PREFIX}${code}`)) ||
    sessionStorage.getItem(`${TOKEN_PREFIX}LATEST`);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function getAuthToken(roomCode = '') {
  const sess = getStoredSession(roomCode);
  return sess ? sess.token : null;
}

export function clearStoredSession(roomCode = '') {
  if (roomCode) {
    sessionStorage.removeItem(`${TOKEN_PREFIX}${String(roomCode).toUpperCase()}`);
  }
  sessionStorage.removeItem(`${TOKEN_PREFIX}LATEST`);
}

export async function apiRequest(url, options = {}) {
  const { method = 'GET', body = null, roomCode = '', isFormData = false } = options;
  const headers = { ...(options.headers || {}) };
  const token = getAuthToken(roomCode);
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const fetchOpts = {
    method,
    headers,
    credentials: 'include',
  };

  if (body !== null && body !== undefined) {
    if (isFormData) {
      fetchOpts.body = body;
    } else {
      headers['Content-Type'] = 'application/json';
      fetchOpts.body = JSON.stringify(body);
    }
  }

  const res = await fetch(url, fetchOpts);
  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  if (!res.ok) {
    const errMsg = (data && data.error) ? data.error : `Request failed (${res.status})`;
    const err = new Error(errMsg);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
