const jwt = require('jsonwebtoken');
const env = require('../config/env');

function signSessionToken(payload) {
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: '24h' });
}

function verifySessionToken(token) {
  try {
    return jwt.verify(token, env.JWT_SECRET);
  } catch {
    return null;
  }
}

function extractTokenFromRequest(req) {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  if (req.cookies) {
    const roomCode = (req.params && req.params.roomCode) ? String(req.params.roomCode).toUpperCase() : null;
    if (roomCode && req.cookies[`cricbid_auth_${roomCode}`]) {
      return req.cookies[`cricbid_auth_${roomCode}`];
    }
    if (req.cookies.cricbid_token) {
      return req.cookies.cricbid_token;
    }
  }
  return null;
}

function setSessionCookie(res, token, roomCode) {
  const opts = {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.COOKIE_SECURE,
    maxAge: 24 * 60 * 60 * 1000,
    path: '/',
  };
  res.cookie('cricbid_token', token, opts);
  if (roomCode) {
    res.cookie(`cricbid_auth_${String(roomCode).toUpperCase()}`, token, opts);
  }
}

function clearSessionCookies(res, roomCode) {
  res.clearCookie('cricbid_token', { path: '/' });
  if (roomCode) {
    res.clearCookie(`cricbid_auth_${String(roomCode).toUpperCase()}`, { path: '/' });
  }
}

function optionalAuth(req, _res, next) {
  const token = extractTokenFromRequest(req);
  if (token) {
    req.user = verifySessionToken(token);
  } else {
    req.user = null;
  }
  next();
}

function requireAuth(req, res, next) {
  const token = extractTokenFromRequest(req);
  const decoded = token ? verifySessionToken(token) : null;
  if (!decoded) {
    return res.status(401).json({ error: 'Authentication required. Please sign in.' });
  }
  req.user = decoded;
  return next();
}

function requireHost(req, res, next) {
  const token = extractTokenFromRequest(req);
  const decoded = token ? verifySessionToken(token) : null;
  if (!decoded || decoded.role !== 'host') {
    return res.status(403).json({ error: 'Host authorization required for this action.' });
  }
  if (req.params.roomCode && decoded.roomCode !== String(req.params.roomCode).toUpperCase()) {
    return res.status(403).json({ error: 'Host session does not match this auction room.' });
  }
  req.user = decoded;
  return next();
}

function requireCaptain(req, res, next) {
  const token = extractTokenFromRequest(req);
  const decoded = token ? verifySessionToken(token) : null;
  if (!decoded || decoded.role !== 'captain') {
    return res.status(403).json({ error: 'Captain authorization required for this action.' });
  }
  if (req.params.roomCode && decoded.roomCode !== String(req.params.roomCode).toUpperCase()) {
    return res.status(403).json({ error: 'Captain session does not match this auction room.' });
  }
  req.user = decoded;
  return next();
}

module.exports = {
  signSessionToken,
  verifySessionToken,
  extractTokenFromRequest,
  setSessionCookie,
  clearSessionCookies,
  optionalAuth,
  requireAuth,
  requireHost,
  requireCaptain,
};
