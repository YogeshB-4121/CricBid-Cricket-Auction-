const express = require('express');
const playerService = require('../services/playerService');
const auctionEngine = require('../services/auctionEngine');
const { requireCaptain } = require('../middleware/auth');
const { bidLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

router.get('/rooms/:roomCode/dashboard', requireCaptain, async (req, res, next) => {
  try {
    const data = await playerService.getCaptainDashboard(
      req.params.roomCode,
      req.user.captainId,
      req.user.teamId
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// Captains cannot register, edit, or delete players — Host manages the player pool
router.use('/rooms/:roomCode/players', requireCaptain, (_req, res) => {
  res.status(403).json({
    error: 'Only the auction host can register or manage auction players and base prices.',
  });
});

router.post('/rooms/:roomCode/bid', requireCaptain, bidLimiter, async (req, res, next) => {
  try {
    const state = await auctionEngine.placeBid({
      roomCode: req.params.roomCode,
      captainId: req.user.captainId,
      teamId: req.user.teamId,
      bidAmountLakhs: req.body ? req.body.bidAmountLakhs : undefined,
    });
    res.json({ state });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
