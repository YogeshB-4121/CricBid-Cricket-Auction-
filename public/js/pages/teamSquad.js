import { resolveCurrentSession } from '../auth.js';
import { mountSquadView } from '../squadView.js';
import { getRoomCodeFromPath, renderNavbar } from '../ui.js';

async function init() {
  const roomCode = getRoomCodeFromPath();
  const match = window.location.pathname.match(/\/squad\/([^/]+)/);
  const teamId = match ? match[1] : '';
  const user = await resolveCurrentSession(roomCode);
  renderNavbar({ active: 'squad', roomCode, user });
  await mountSquadView({ roomCode, teamId, isSharePage: false });
}

init();
