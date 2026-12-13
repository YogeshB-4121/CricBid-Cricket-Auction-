const path = require('path');
const express = require('express');

const router = express.Router();
const PAGES_DIR = path.resolve(__dirname, '../../frontend/pages');

function sendPage(filename) {
  return (_req, res) => {
    res.sendFile(path.join(PAGES_DIR, filename));
  };
}

// 1. Home Page
router.get('/', sendPage('index.html'));
// 2. Create Auction Room
router.get('/create', sendPage('create-room.html'));
// 3. Number of Teams Setup
router.get('/setup/:roomCode/teams-count', sendPage('teams-count.html'));
// 4. Team & Captain Registration
router.get('/setup/:roomCode/teams', sendPage('teams-setup.html'));
// 5. Captain Login Page
router.get('/captain/login', sendPage('captain-login.html'));
// 6. Captain Dashboard
router.get('/auction/:roomCode/captain', sendPage('captain-dashboard.html'));
// 7. Player Registration Page
router.get('/auction/:roomCode/captain/players', sendPage('player-registration.html'));
// 8. Player Pool Management Page
router.get('/auction/:roomCode/host/pool', sendPage('pool-management.html'));
// 9. Auction Lobby
router.get('/auction/:roomCode/lobby', sendPage('lobby.html'));
// 10. Live Auction Host Dashboard
router.get('/auction/:roomCode/host', sendPage('live-host.html'));
// 11. Live Auction Captain Dashboard
router.get('/auction/:roomCode/live', sendPage('live-captain.html'));
// 12. Live Auction Spectator Page
router.get('/auction/:roomCode/watch', sendPage('live-spectator.html'));
// 13. Team Squad Page
router.get('/auction/:roomCode/squad/:teamId', sendPage('team-squad.html'));
// 14. Final Auction Results Page
router.get('/auction/:roomCode/results', sendPage('results.html'));
// 15. Shareable Team Squad Page
router.get('/auction/:roomCode/team/:teamId', sendPage('share-squad.html'));
// 16. Explicit 404 Page
router.get('/404', (_req, res) => {
  res.status(404).sendFile(path.join(PAGES_DIR, '404.html'));
});

module.exports = router;
