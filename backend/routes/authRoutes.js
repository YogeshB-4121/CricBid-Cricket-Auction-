const express = require('express');
const roomService = require('../services/roomService');
const { authLimiter } = require('../middleware/rateLimiter');
const {
  signSessionToken,
  setSessionCookie,
  clearSessionCookies,
  optionalAuth,
} = require('../middleware/auth');

const router = express.Router();

router.post('/host-login', authLimiter, async (req, res, next) => {
  try {
    const { roomCode, passcode } = req.body || {};
    const room = await roomService.verifyHostLogin(roomCode, passcode);
    const payload = {
      role: 'host',
      roomId: room.id,
      roomCode: room.room_code,
      hostName: room.host_name,
    };
    const token = signSessionToken(payload);
    setSessionCookie(res, token, room.room_code);
    res.json({ token, user: payload });
  } catch (err) {
    next(err);
  }
});

router.post('/captain-login', authLimiter, async (req, res, next) => {
  try {
    const { roomCode, username, credential } = req.body || {};
    const captain = await roomService.verifyCaptainCredentials({
      roomCode,
      username,
      credential,
    });
    const payload = {
      role: 'captain',
      roomId: captain.auction_room_id,
      roomCode: captain.room_code,
      captainId: captain.id,
      teamId: captain.team_id,
      captainName: captain.captain_name,
      teamName: captain.team_name,
      username: captain.username,
    };
    const token = signSessionToken(payload);
    setSessionCookie(res, token, captain.room_code);
    res.json({ token, user: payload });
  } catch (err) {
    next(err);
  }
});

router.get('/me', optionalAuth, (req, res) => {
  if (!req.user) {
    return res.json({ authenticated: false, user: null });
  }
  return res.json({ authenticated: true, user: req.user });
});

router.post('/logout', (req, res) => {
  const roomCode = (req.body && req.body.roomCode) || null;
  clearSessionCookies(res, roomCode);
  res.json({ ok: true });
});

module.exports = router;
