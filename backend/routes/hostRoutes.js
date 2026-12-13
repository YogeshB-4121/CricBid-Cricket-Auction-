const express = require('express');
const playerService = require('../services/playerService');
const auctionEngine = require('../services/auctionEngine');
const { requireHost } = require('../middleware/auth');
const { uploadLimiter } = require('../middleware/rateLimiter');
const { upload, saveValidatedImage } = require('../middleware/upload');

const router = express.Router();

router.get('/rooms/:roomCode/pool', requireHost, async (req, res, next) => {
  try {
    const data = await playerService.getConsolidatedPool(req.params.roomCode);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/players', requireHost, async (req, res, next) => {
  try {
    const player = await playerService.registerPlayerByHost(req.params.roomCode, req.body || {});
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.status(201).json({ player });
  } catch (err) {
    next(err);
  }
});

router.put('/rooms/:roomCode/players/:playerId', requireHost, async (req, res, next) => {
  try {
    const player = await playerService.updatePlayerByHost(
      req.params.roomCode,
      req.params.playerId,
      req.body || {}
    );
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json({ player });
  } catch (err) {
    next(err);
  }
});

router.delete('/rooms/:roomCode/players/:playerId', requireHost, async (req, res, next) => {
  try {
    const result = await playerService.deletePlayerByHost(req.params.roomCode, req.params.playerId);
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post(
  '/rooms/:roomCode/upload-photo',
  requireHost,
  uploadLimiter,
  upload.single('image'),
  (req, res, next) => {
    try {
      const url = saveValidatedImage(req.file);
      if (!url) {
        return res.status(400).json({ error: 'No photo file provided.' });
      }
      return res.json({ url });
    } catch (err) {
      return next(err);
    }
  }
);

router.post('/rooms/:roomCode/lock-registration', requireHost, async (req, res, next) => {
  try {
    const locked = Boolean(req.body && req.body.locked);
    const room = await playerService.setRegistrationLock(req.params.roomCode, locked);
    const state = await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json({ registrationLocked: room.registration_locked, state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/randomize-order', requireHost, async (req, res, next) => {
  try {
    const pool = await playerService.randomizePoolOrder(req.params.roomCode);
    await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json(pool);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/open-lobby', requireHost, async (req, res, next) => {
  try {
    const room = await playerService.moveToLobby(req.params.roomCode);
    const state = await auctionEngine.broadcastFullState(req.params.roomCode);
    res.json({ auctionStatus: room.auction_status, state });
  } catch (err) {
    next(err);
  }
});

router.put('/rooms/:roomCode/settings', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.updateAuctionSettings(req.params.roomCode, req.body || {});
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/start', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.startAuction(req.params.roomCode);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/pause', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.pauseAuction(req.params.roomCode);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/resume', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.resumeAuction(req.params.roomCode);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/next-player', requireHost, async (req, res, next) => {
  try {
    const playerId = req.body ? req.body.playerId : null;
    const state = await auctionEngine.selectNextPlayer(req.params.roomCode, playerId);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/reset-timer', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.resetPlayerTimer(req.params.roomCode);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/sold', requireHost, async (req, res, next) => {
  try {
    const result = await auctionEngine.markPlayerSold(req.params.roomCode);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/unsold', requireHost, async (req, res, next) => {
  try {
    const result = await auctionEngine.markPlayerUnsold(req.params.roomCode);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/reauction', requireHost, async (req, res, next) => {
  try {
    const playerId = req.body ? req.body.playerId : null;
    const state = await auctionEngine.reauctionUnsoldPlayer(req.params.roomCode, playerId);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/reauction-all', requireHost, async (req, res, next) => {
  try {
    const state = await auctionEngine.reauctionAllUnsold(req.params.roomCode);
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/undo-sale', requireHost, async (req, res, next) => {
  try {
    const result = await auctionEngine.undoLastSale(req.params.roomCode);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

router.post('/rooms/:roomCode/auction/end', requireHost, async (req, res, next) => {
  try {
    const result = await auctionEngine.endAuction(req.params.roomCode);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
