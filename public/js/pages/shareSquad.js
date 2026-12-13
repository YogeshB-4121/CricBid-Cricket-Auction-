import { mountSquadView } from '../squadView.js';
import { getRoomCodeFromPath, renderNavbar } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const match = window.location.pathname.match(/\/team\/([^/]+)/);
  const teamId = match ? match[1] : '';
  renderNavbar({ active: 'share-squad', roomCode, user: null });
  await mountSquadView({ roomCode, teamId, isSharePage: true });
}

init();
