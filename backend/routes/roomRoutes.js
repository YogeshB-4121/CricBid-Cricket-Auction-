const express = require('express');
const roomService = require('../services/roomService');
const auctionEngine = require('../services/auctionEngine');
const { signSessionToken, setSessionCookie, optionalAuth, requireHost } = require('../middleware/auth');
const { authLimiter, uploadLimiter } = require('../middleware/rateLimiter');
const { upload, saveValidatedImage } = require('../middleware/upload');

const router = express.Router();

router.get('/recent', async (_req, res, next) => {
  try {
    const rooms = await roomService.listRecentRooms();
    res.json({ rooms });
  } catch (err) {
    next(err);
  }
});

router.post('/', async (req, res, next) => {
  try {
    const room = await roomService.createRoom(req.body || {});
    const hostSession = {
      role: 'host',
      roomId: room.id,
      roomCode: room.room_code,
      hostName: room.host_name,
    };
    const token = signSessionToken(hostSession);
    setSessionCookie(res, token, room.room_code);
    res.status(201).json({
      token,
      user: hostSession,
      room: {
        id: room.id,
        roomCode: room.room_code,
        roomName: room.room_name,
        hostName: room.host_name,
        numberOfTeams: room.number_of_teams,
        startingPurseLakhs: Number(room.starting_purse_lakhs),
        bidTimerSeconds: Number(room.bid_timer_seconds),
        spectatorLinkToken: room.spectator_link_token,
        auctionStatus: room.auction_status,
      },
    });
  } catch (err) {
    next(err);
  }
});

router.get('/:roomCode', optionalAuth, async (req, res, next) => {
  try {
    const room = await roomService.getRoomByCode(req.params.roomCode);
    const isHost = req.user && req.user.role === 'host' && req.user.roomCode === room.room_code;
    const teams = isHost
      ? await roomService.getTeamsForHost(room.id)
      : await roomService.getTeamsPublic(room.id);

    res.json({
      room: {
        id: room.id,
        roomCode: room.room_code,
        roomName: room.room_name,
        hostName: room.host_name,
        auctionStatus: room.auction_status,
        numberOfTeams: room.number_of_teams,
        startingPurseLakhs: Number(room.starting_purse_lakhs),
        bidTimerSeconds: Number(room.bid_timer_seconds),
        bidIncrements: room.bid_increments_json,
        autoConfirmOnTimer: Boolean(room.auto_confirm_on_timer),
        registrationLocked: Boolean(room.registration_locked),
        teamsConfirmed: Boolean(room.teams_confirmed),
        spectatorLinkToken: room.spectator_link_token,
      },
      teams,
      isHost,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:roomCode/team-count', requireHost, async (req, res, next) => {
  try {
    const room = await roomService.updateTeamCount(req.params.roomCode, req.body.numberOfTeams);
    res.json({
      roomCode: room.room_code,
      numberOfTeams: room.number_of_teams,
    });
  } catch (err) {
    next(err);
  }
});

router.put('/:roomCode/teams', requireHost, async (req, res, next) => {
  try {
    const teams = await roomService.saveTeamsSetup(req.params.roomCode, req.body.teams);
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json({ teams });
  } catch (err) {
    next(err);
  }
});

router.post('/:roomCode/confirm-teams', requireHost, async (req, res, next) => {
  try {
    const room = await roomService.confirmTeamsAndContinue(req.params.roomCode);
    const teams = await roomService.getTeamsForHost(room.id);
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json({
      confirmed: true,
      room: {
        roomCode: room.room_code,
        auctionStatus: room.auction_status,
        teamsConfirmed: room.teams_confirmed,
      },
      teams,
    });
  } catch (err) {
    next(err);
  }
});

router.post(
  '/:roomCode/upload-logo',
  requireHost,
  uploadLimiter,
  upload.single('image'),
  (req, res, next) => {
    try {
      const url = saveValidatedImage(req.file);
      if (!url) {
        return res.status(400).json({ error: 'No image file provided.' });
      }
      return res.json({ url });
    } catch (err) {
      return next(err);
    }
  }
);

router.delete('/:roomCode', authLimiter, optionalAuth, async (req, res, next) => {
  try {
    const code = String(req.params.roomCode || '').trim().toUpperCase();
    const isAuthedHost = req.user && req.user.role === 'host' && req.user.roomCode === code;
    if (!isAuthedHost) {
      const passcode = req.body && req.body.passcode;
      if (!passcode) {
        return res.status(401).json({ error: 'Host passcode is required to delete this auction room.' });
      }
      await roomService.verifyHostLogin(code, passcode);
    }

    auctionEngine.clearRoomTimer(code);
    auctionEngine.clearAutoNextTimer(code);
    auctionEngine.emitRoomDeleted(code);
    const result = await roomService.deleteRoom(code);
    return res.json(result);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
