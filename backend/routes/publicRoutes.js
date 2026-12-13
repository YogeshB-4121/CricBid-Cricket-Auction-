const express = require('express');
const auctionEngine = require('../services/auctionEngine');
const roomService = require('../services/roomService');
const exportService = require('../services/exportService');

const router = express.Router();

router.get('/rooms/:roomCode/state', async (req, res, next) => {
  try {
    const state = await auctionEngine.getAuctionState(req.params.roomCode);
    res.json(state);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomCode/teams/:teamId/squad', async (req, res, next) => {
  try {
    const data = await roomService.getTeamSquad(req.params.roomCode, req.params.teamId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomCode/results', async (req, res, next) => {
  try {
    const data = await roomService.getAuctionResults(req.params.roomCode);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomCode/teams/:teamId/pdf', async (req, res, next) => {
  try {
    const pdfBuffer = await exportService.generateSquadPdfBuffer(req.params.roomCode, req.params.teamId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="squad-${req.params.roomCode}-${req.params.teamId.slice(0, 8)}.pdf"`);
    res.send(pdfBuffer);
  } catch (err) {
    next(err);
  }
});

router.get('/rooms/:roomCode/teams/:teamId/report', async (req, res, next) => {
  try {
    const csv = await exportService.generateTeamReportCsv(req.params.roomCode, req.params.teamId);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="team-report-${req.params.roomCode}-${req.params.teamId.slice(0, 8)}.csv"`);
    res.send(csv);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
