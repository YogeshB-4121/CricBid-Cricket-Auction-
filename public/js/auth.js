import { apiRequest, getStoredSession, saveSession, clearStoredSession } from './api.js';

export async function resolveCurrentSession(roomCode = '') {
  const stored = getStoredSession(roomCode);
  if (stored && stored.user && (!roomCode || stored.user.roomCode === roomCode.toUpperCase())) {
    return stored.user;
  }
  try {
    const data = await apiRequest('/api/auth/me', { roomCode });
    if (data.authenticated && data.user) {
      return data.user;
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function loginHost(roomCode, passcode) {
  const data = await apiRequest('/api/auth/host-login', {
    method: 'POST',
    body: { roomCode, passcode },
    roomCode,
  });
  saveSession(data.user.roomCode, data.token, data.user);
  return data;
}

export async function loginCaptain({ roomCode, username, credential, inviteToken }) {
  const data = await apiRequest('/api/auth/captain-login', {
    method: 'POST',
    body: { roomCode, username, credential, inviteToken },
    roomCode,
  });
  saveSession(data.user.roomCode, data.token, data.user);
  return data;
}

export async function logoutSession(roomCode = '') {
  try {
    await apiRequest('/api/auth/logout', { method: 'POST', body: { roomCode }, roomCode });
  } finally {
    clearStoredSession(roomCode);
  }
}
