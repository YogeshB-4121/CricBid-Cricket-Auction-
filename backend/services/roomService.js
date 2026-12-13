const bcrypt = require('bcryptjs');
const db = require('../config/database');
const {
  STARTING_PURSE_LAKHS,
  DEFAULT_BID_PROGRESSION_LAKHS,
  generateUuid,
  generateRoomCode,
  generateToken,
  hashCredentialLookup,
  sanitizeText,
  sanitizeColor,
  makeShortCode,
  parseBidProgression,
} = require('./utils');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

async function createRoom({
  roomName,
  hostName,
  hostPasscode,
  numberOfTeams,
  bidTimerSeconds = 15,
  bidIncrements = DEFAULT_BID_PROGRESSION_LAKHS,
  autoConfirmOnTimer = true,
}) {
  const cleanRoomName = sanitizeText(roomName, 120);
  const cleanHostName = sanitizeText(hostName, 100);
  const passcode = String(hostPasscode || '').trim();
  const teamCount = Number(numberOfTeams);
  const timerSec = Number(bidTimerSeconds || 15);

  if (!cleanRoomName || cleanRoomName.length < 2) {
    throw httpError(400, 'Room name must be at least 2 characters.');
  }
  if (!cleanHostName || cleanHostName.length < 2) {
    throw httpError(400, 'Host name must be at least 2 characters.');
  }
  if (passcode.length < 4) {
    throw httpError(400, 'Host passcode must be at least 4 characters.');
  }
  if (!Number.isInteger(teamCount) || teamCount < 2 || teamCount > 20) {
    throw httpError(400, 'Number of teams must be an integer between 2 and 20.');
  }
  if (!Number.isInteger(timerSec) || timerSec < 5 || timerSec > 120) {
    throw httpError(400, 'Bid timer must be between 5 and 120 seconds.');
  }

  const progression = parseBidProgression(bidIncrements);
  const passcodeHash = await bcrypt.hash(passcode, 10);
  const roomId = generateUuid();
  let roomCode = generateRoomCode();
  const spectatorToken = generateToken(24);

  // Ensure unique room code
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const existing = await db.query('SELECT id FROM auction_rooms WHERE room_code = $1', [roomCode]);
    if (existing.rows.length === 0) break;
    roomCode = generateRoomCode();
  }

  await db.transaction(async (tx) => {
    await tx.query(
      `INSERT INTO auction_rooms (
        id, room_code, room_name, host_name, host_passcode_hash,
        auction_status, number_of_teams, starting_purse_lakhs,
        bid_timer_seconds, bid_increments_json, auto_confirm_on_timer,
        spectator_link_token
      ) VALUES ($1, $2, $3, $4, $5, 'setup', $6, $7, $8, $9::jsonb, $10, $11)`,
      [
        roomId,
        roomCode,
        cleanRoomName,
        cleanHostName,
        passcodeHash,
        teamCount,
        STARTING_PURSE_LAKHS,
        timerSec,
        JSON.stringify(progression),
        Boolean(autoConfirmOnTimer),
        spectatorToken,
      ]
    );

    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
       VALUES ($1, $2, 'ROOM_CREATED', 'host', $3::jsonb)`,
      [generateUuid(), roomId, JSON.stringify({ roomName: cleanRoomName, numberOfTeams: teamCount })]
    );
  });

  return getRoomByCode(roomCode);
}

async function getRoomByCode(roomCode) {
  const code = String(roomCode || '').trim().toUpperCase();
  const res = await db.query('SELECT * FROM auction_rooms WHERE room_code = $1', [code]);
  if (res.rows.length === 0) {
    throw httpError(404, 'Auction room not found.');
  }
  return res.rows[0];
}

async function verifyHostLogin(roomCode, passcode) {
  const room = await getRoomByCode(roomCode);
  const valid = await bcrypt.compare(String(passcode || ''), room.host_passcode_hash);
  if (!valid) {
    throw httpError(401, 'Invalid room code or host passcode.');
  }
  return room;
}

async function updateTeamCount(roomCode, numberOfTeams) {
  const count = Number(numberOfTeams);
  if (!Number.isInteger(count) || count < 2 || count > 20) {
    throw httpError(400, 'Number of teams must be between 2 and 20.');
  }
  const room = await getRoomByCode(roomCode);
  if (room.teams_confirmed) {
    throw httpError(400, 'Teams have already been confirmed for this auction room.');
  }
  await db.query(
    'UPDATE auction_rooms SET number_of_teams = $1, updated_at = NOW() WHERE id = $2',
    [count, room.id]
  );
  return getRoomByCode(roomCode);
}

async function saveTeamsSetup(roomCode, teamsPayload) {
  const room = await getRoomByCode(roomCode);
  if (room.teams_confirmed) {
    throw httpError(400, 'Teams are already confirmed and locked.');
  }
  if (!Array.isArray(teamsPayload) || teamsPayload.length < 2 || teamsPayload.length > 20) {
    throw httpError(400, 'You must configure between 2 and 20 teams.');
  }

  const seenNames = new Set();
  const seenUsernames = new Set();
  const seenCredentials = new Set();

  const normalized = await Promise.all(
    teamsPayload.map(async (item, idx) => {
      const teamName = sanitizeText(item.teamName, 100);
      const captainName = sanitizeText(item.captainName, 100);
      const username = sanitizeText(item.captainUsername, 64).toLowerCase();
      const credential = String(item.captainCredential || '').trim();
      const teamColor = sanitizeColor(item.teamColor);
      const teamLogoUrl = item.teamLogoUrl ? sanitizeText(item.teamLogoUrl, 500) : null;
      const existingTeamId = item.id || null;

      if (!teamName || teamName.length < 2) {
        throw httpError(400, `Team #${idx + 1}: Team name is required (min 2 chars).`);
      }
      if (!captainName || captainName.length < 2) {
        throw httpError(400, `Team #${idx + 1}: Captain name is required (min 2 chars).`);
      }
      if (!username || !/^[a-z0-9_.-]{3,40}$/.test(username)) {
        throw httpError(400, `Team #${idx + 1}: Captain username must be 3-40 alphanumeric/._- characters.`);
      }

      const nameKey = teamName.toLowerCase();
      if (seenNames.has(nameKey)) {
        throw httpError(400, `Duplicate team name: "${teamName}".`);
      }
      seenNames.add(nameKey);

      if (seenUsernames.has(username)) {
        throw httpError(400, `Duplicate captain username: "${username}".`);
      }
      seenUsernames.add(username);

      if (!existingTeamId && credential.length < 4) {
        throw httpError(400, `Team #${idx + 1}: Captain access credential must be at least 4 characters.`);
      }
      if (credential && credential.length < 4) {
        throw httpError(400, `Team #${idx + 1}: Captain access credential must be at least 4 characters.`);
      }
      if (credential && credential.toUpperCase() === room.room_code.toUpperCase()) {
        throw httpError(400, `Team #${idx + 1}: Captain credential must be different from the Room Code (${room.room_code}).`);
      }

      let credentialLookupHash = null;
      if (credential) {
        if (seenCredentials.has(credential)) {
          throw httpError(400, `Team #${idx + 1}: Each captain must have a unique access credential.`);
        }
        seenCredentials.add(credential);
        credentialLookupHash = hashCredentialLookup(credential);
        const dupCred = await db.query(
          'SELECT id FROM captains WHERE credential_lookup_hash = $1 AND auction_room_id <> $2',
          [credentialLookupHash, room.id]
        );
        if (dupCred.rows.length > 0) {
          throw httpError(400, `Team #${idx + 1}: That captain credential is already in use. Please choose a different credential.`);
        }
      }

      const credentialHash = credential ? await bcrypt.hash(credential, 10) : null;
      return {
        existingTeamId,
        teamName,
        shortCode: makeShortCode(teamName),
        teamColor,
        teamLogoUrl,
        captainName,
        username,
        credentialHash,
        credentialLookupHash,
      };
    })
  );

  const savedTeams = await db.transaction(async (tx) => {
    // Load existing teams & captains to preserve credentials/tokens if not replaced
    const prevTeamsRes = await tx.query(
      `SELECT t.id AS team_id, c.id AS captain_id, c.credential_hash, c.credential_lookup_hash, c.invite_token, t.share_token
       FROM teams t JOIN captains c ON c.team_id = t.id
       WHERE t.auction_room_id = $1`,
      [room.id]
    );
    const prevByTeamId = new Map(prevTeamsRes.rows.map((r) => [r.team_id, r]));

    // Clear teams not in payload or replace cleanly before confirm
    await tx.query('DELETE FROM teams WHERE auction_room_id = $1', [room.id]);

    const result = [];
    for (let i = 0; i < normalized.length; i += 1) {
      const entry = normalized[i];
      const prev = entry.existingTeamId ? prevByTeamId.get(entry.existingTeamId) : null;
      const teamId = entry.existingTeamId && prev ? entry.existingTeamId : generateUuid();
      const captainId = prev ? prev.captain_id : generateUuid();
      const credentialHash = entry.credentialHash || (prev ? prev.credential_hash : null);
      const credentialLookupHash = entry.credentialLookupHash || (prev ? prev.credential_lookup_hash : null);
      if (!credentialHash) {
        throw httpError(400, `Captain credential is required for team "${entry.teamName}".`);
      }
      const inviteToken = prev ? prev.invite_token : generateToken(24);
      const shareToken = prev ? prev.share_token : generateToken(18);

      await tx.query(
        `INSERT INTO teams (
          id, auction_room_id, team_name, team_short_code, team_color, team_logo_url,
          captain_id, starting_purse_lakhs, remaining_purse_lakhs, total_spending_lakhs,
          players_purchased_count, team_order, share_token
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8, 0, 0, $9, $10)`,
        [
          teamId,
          room.id,
          entry.teamName,
          entry.shortCode,
          entry.teamColor,
          entry.teamLogoUrl,
          captainId,
          room.starting_purse_lakhs,
          i + 1,
          shareToken,
        ]
      );

      await tx.query(
        `INSERT INTO captains (
          id, auction_room_id, team_id, captain_name, username, credential_hash, credential_lookup_hash, invite_token
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          captainId,
          room.id,
          teamId,
          entry.captainName,
          entry.username,
          credentialHash,
          credentialLookupHash,
          inviteToken,
        ]
      );

      result.push({
        id: teamId,
        teamName: entry.teamName,
        shortCode: entry.shortCode,
        teamColor: entry.teamColor,
        teamLogoUrl: entry.teamLogoUrl,
        captainId,
        captainName: entry.captainName,
        captainUsername: entry.username,
        inviteToken,
        shareToken,
        startingPurseLakhs: Number(room.starting_purse_lakhs),
        remainingPurseLakhs: Number(room.starting_purse_lakhs),
      });
    }

    await tx.query(
      'UPDATE auction_rooms SET number_of_teams = $1, updated_at = NOW() WHERE id = $2',
      [normalized.length, room.id]
    );

    return result;
  });

  return savedTeams;
}

async function confirmTeamsAndContinue(roomCode) {
  const room = await getRoomByCode(roomCode);
  const teamsRes = await db.query(
    'SELECT COUNT(*)::int AS count FROM teams WHERE auction_room_id = $1',
    [room.id]
  );
  const count = teamsRes.rows[0].count;
  if (count < 2 || count > 20) {
    throw httpError(400, 'At least 2 teams (up to 20) must be registered before confirming.');
  }

  await db.transaction(async (tx) => {
    await tx.query(
      `UPDATE auction_rooms
       SET teams_confirmed = true,
           auction_status = CASE WHEN auction_status = 'setup' THEN 'registration_open' ELSE auction_status END,
           number_of_teams = $1,
           updated_at = NOW()
       WHERE id = $2`,
      [count, room.id]
    );
    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
       VALUES ($1, $2, 'TEAMS_CONFIRMED', 'host', $3::jsonb)`,
      [generateUuid(), room.id, JSON.stringify({ teamCount: count })]
    );
  });

  return getRoomByCode(roomCode);
}

async function getTeamsForHost(roomId) {
  const res = await db.query(
    `SELECT t.id, t.team_name, t.team_short_code, t.team_color, t.team_logo_url,
            t.starting_purse_lakhs, t.remaining_purse_lakhs, t.total_spending_lakhs,
            t.players_purchased_count, t.share_token,
            c.id AS captain_id, c.captain_name, c.username AS captain_username
     FROM teams t
     JOIN captains c ON c.team_id = t.id
     WHERE t.auction_room_id = $1
     ORDER BY t.team_order ASC, t.created_at ASC, t.team_name ASC`,
    [roomId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    teamName: r.team_name,
    shortCode: r.team_short_code,
    teamColor: r.team_color,
    teamLogoUrl: r.team_logo_url,
    startingPurseLakhs: Number(r.starting_purse_lakhs),
    remainingPurseLakhs: Number(r.remaining_purse_lakhs),
    totalSpendingLakhs: Number(r.total_spending_lakhs),
    playersPurchasedCount: Number(r.players_purchased_count),
    shareToken: r.share_token,
    captainId: r.captain_id,
    captainName: r.captain_name,
    captainUsername: r.captain_username,
  }));
}

async function getTeamsPublic(roomId) {
  const res = await db.query(
    `SELECT t.id, t.team_name, t.team_short_code, t.team_color, t.team_logo_url,
            t.starting_purse_lakhs, t.remaining_purse_lakhs, t.total_spending_lakhs,
            t.players_purchased_count, t.share_token,
            c.captain_name
     FROM teams t
     JOIN captains c ON c.team_id = t.id
     WHERE t.auction_room_id = $1
     ORDER BY t.team_order ASC, t.created_at ASC, t.team_name ASC`,
    [roomId]
  );
  return res.rows.map((r) => ({
    id: r.id,
    teamName: r.team_name,
    shortCode: r.team_short_code,
    teamColor: r.team_color,
    teamLogoUrl: r.team_logo_url,
    startingPurseLakhs: Number(r.starting_purse_lakhs),
    remainingPurseLakhs: Number(r.remaining_purse_lakhs),
    totalSpendingLakhs: Number(r.total_spending_lakhs),
    playersPurchasedCount: Number(r.players_purchased_count),
    shareToken: r.share_token,
    captainName: r.captain_name,
  }));
}

async function verifyCaptainCredentials({ roomCode, username, credential }) {
  const cleanCred = String(credential || '').trim();
  if (!cleanCred) {
    throw httpError(400, 'Captain access credential is required.');
  }

  // Credential-only login path (single Captain Credential input)
  if (!roomCode && !username) {
    const lookupHash = hashCredentialLookup(cleanCred);
    const res = await db.query(
      `SELECT c.*, r.room_code, r.room_name, t.team_name
       FROM captains c
       JOIN auction_rooms r ON r.id = c.auction_room_id
       JOIN teams t ON t.id = c.team_id
       WHERE c.credential_lookup_hash = $1`,
      [lookupHash]
    );
    if (res.rows.length === 0) {
      throw httpError(401, 'Invalid captain access credential.');
    }
    const cap = res.rows[0];
    if (cleanCred.toUpperCase() === cap.room_code.toUpperCase()) {
      throw httpError(401, 'Room codes cannot be used as captain credentials.');
    }
    const ok = await bcrypt.compare(cleanCred, cap.credential_hash);
    if (!ok) {
      throw httpError(401, 'Invalid captain access credential.');
    }
    await db.query('UPDATE captains SET last_active_at = NOW() WHERE id = $1', [cap.id]);
    return cap;
  }

  const code = String(roomCode || '').trim().toUpperCase();
  const cleanUser = sanitizeText(username, 64).toLowerCase();
  if (!code || !cleanUser) {
    throw httpError(400, 'Captain access credential is required.');
  }
  if (cleanCred.toUpperCase() === code) {
    throw httpError(401, 'Captain credential must be different from the Room Code.');
  }
  const res = await db.query(
    `SELECT c.*, r.room_code, r.room_name, t.team_name
     FROM captains c
     JOIN auction_rooms r ON r.id = c.auction_room_id
     JOIN teams t ON t.id = c.team_id
     WHERE r.room_code = $1 AND c.username = $2`,
    [code, cleanUser]
  );
  if (res.rows.length === 0) {
    throw httpError(401, 'Invalid captain credentials.');
  }
  const cap = res.rows[0];
  const ok = await bcrypt.compare(cleanCred, cap.credential_hash);
  if (!ok) {
    throw httpError(401, 'Invalid captain credentials.');
  }
  await db.query('UPDATE captains SET last_active_at = NOW() WHERE id = $1', [cap.id]);
  return cap;
}

async function getTeamSquad(roomCode, teamId) {
  const room = await getRoomByCode(roomCode);
  const teamRes = await db.query(
    `SELECT t.*, c.captain_name
     FROM teams t
     JOIN captains c ON c.team_id = t.id
     WHERE t.auction_room_id = $1 AND t.id = $2`,
    [room.id, teamId]
  );
  if (teamRes.rows.length === 0) {
    throw httpError(404, 'Team not found in this auction room.');
  }
  const team = teamRes.rows[0];

  const squadRes = await db.query(
    `SELECT p.id, p.player_name, p.role, p.base_price_lakhs, p.photo_url,
            p.nationality, p.age, p.description,
            ts.purchase_price_lakhs, ts.acquired_at
     FROM team_squads ts
     JOIN players p ON p.id = ts.player_id
     WHERE ts.auction_room_id = $1 AND ts.team_id = $2
     ORDER BY ts.acquired_at ASC`,
    [room.id, team.id]
  );

  const squad = squadRes.rows.map((p) => ({
    id: p.id,
    playerName: p.player_name,
    role: p.role,
    basePriceLakhs: Number(p.base_price_lakhs),
    purchasePriceLakhs: Number(p.purchase_price_lakhs),
    photoUrl: p.photo_url,
    nationality: p.nationality,
    age: p.age,
    description: p.description,
    acquiredAt: p.acquired_at,
  }));

  const roleBreakdown = {
    Batter: squad.filter((p) => p.role === 'Batter'),
    Bowler: squad.filter((p) => p.role === 'Bowler'),
    'All-Rounder': squad.filter((p) => p.role === 'All-Rounder'),
    'Batter-Wicketkeeper': squad.filter((p) => p.role === 'Batter-Wicketkeeper'),
  };

  return {
    room: {
      id: room.id,
      roomCode: room.room_code,
      roomName: room.room_name,
      auctionStatus: room.auction_status,
    },
    team: {
      id: team.id,
      teamName: team.team_name,
      shortCode: team.team_short_code,
      teamColor: team.team_color,
      teamLogoUrl: team.team_logo_url,
      captainName: team.captain_name,
      startingPurseLakhs: Number(team.starting_purse_lakhs),
      remainingPurseLakhs: Number(team.remaining_purse_lakhs),
      totalSpendingLakhs: Number(team.total_spending_lakhs),
      playersPurchasedCount: Number(team.players_purchased_count),
      shareToken: team.share_token,
    },
    squad,
    roleBreakdown,
  };
}

async function getAuctionResults(roomCode) {
  const room = await getRoomByCode(roomCode);
  const teams = await getTeamsPublic(room.id);

  const squadsRes = await db.query(
    `SELECT ts.team_id, ts.purchase_price_lakhs, ts.acquired_at,
            p.id AS player_id, p.player_name, p.role, p.base_price_lakhs, p.photo_url, p.nationality
     FROM team_squads ts
     JOIN players p ON p.id = ts.player_id
     WHERE ts.auction_room_id = $1
     ORDER BY ts.purchase_price_lakhs DESC, ts.acquired_at ASC`,
    [room.id]
  );

  const playersCountRes = await db.query(
    `SELECT
       COUNT(*)::int AS total_players,
       COUNT(*) FILTER (WHERE auction_status = 'sold')::int AS total_sold,
       COUNT(*) FILTER (WHERE auction_status = 'unsold')::int AS total_unsold,
       COUNT(*) FILTER (WHERE auction_status = 'pending' OR auction_status = 'live')::int AS total_pending
     FROM players WHERE auction_room_id = $1`,
    [room.id]
  );

  const counts = playersCountRes.rows[0];
  const squadsByTeam = new Map();
  for (const t of teams) squadsByTeam.set(t.id, []);

  let highestOverall = null;
  for (const row of squadsRes.rows) {
    const entry = {
      id: row.player_id,
      playerName: row.player_name,
      role: row.role,
      basePriceLakhs: Number(row.base_price_lakhs),
      purchasePriceLakhs: Number(row.purchase_price_lakhs),
      photoUrl: row.photo_url,
      nationality: row.nationality,
      acquiredAt: row.acquired_at,
      teamId: row.team_id,
    };
    if (!highestOverall || entry.purchasePriceLakhs > highestOverall.purchasePriceLakhs) {
      const teamObj = teams.find((t) => t.id === row.team_id);
      highestOverall = { ...entry, teamName: teamObj ? teamObj.teamName : '' };
    }
    if (squadsByTeam.has(row.team_id)) {
      squadsByTeam.get(row.team_id).push(entry);
    }
  }

  const teamResults = teams.map((t) => {
    const squad = squadsByTeam.get(t.id) || [];
    const roleCounts = {
      Batter: squad.filter((p) => p.role === 'Batter').length,
      Bowler: squad.filter((p) => p.role === 'Bowler').length,
      'All-Rounder': squad.filter((p) => p.role === 'All-Rounder').length,
      'Batter-Wicketkeeper': squad.filter((p) => p.role === 'Batter-Wicketkeeper').length,
    };
    const mostExpensive = squad.length > 0 ? squad[0] : null;
    return {
      ...t,
      squad,
      roleCounts,
      mostExpensivePlayer: mostExpensive,
    };
  });

  const unsoldRes = await db.query(
    `SELECT id, player_name, role, base_price_lakhs, photo_url, nationality
     FROM players
     WHERE auction_room_id = $1 AND auction_status = 'unsold'
     ORDER BY base_price_lakhs DESC, player_name ASC`,
    [room.id]
  );

  return {
    room: {
      id: room.id,
      roomCode: room.room_code,
      roomName: room.room_name,
      hostName: room.host_name,
      auctionStatus: room.auction_status,
      startingPurseLakhs: Number(room.starting_purse_lakhs),
    },
    stats: {
      totalPlayers: counts.total_players,
      totalSold: counts.total_sold,
      totalUnsold: counts.total_unsold,
      totalPending: counts.total_pending,
      highestPricedPlayer: highestOverall,
    },
    teams: teamResults,
    unsoldPlayers: unsoldRes.rows.map((p) => ({
      id: p.id,
      playerName: p.player_name,
      role: p.role,
      basePriceLakhs: Number(p.base_price_lakhs),
      photoUrl: p.photo_url,
      nationality: p.nationality,
    })),
  };
}

async function listRecentRooms() {
  const res = await db.query(
    `SELECT room_code, room_name, host_name, auction_status, number_of_teams, created_at
     FROM auction_rooms
     ORDER BY created_at DESC
     LIMIT 12`
  );
  return res.rows.map((r) => ({
    roomCode: r.room_code,
    roomName: r.room_name,
    hostName: r.host_name,
    auctionStatus: r.auction_status,
    numberOfTeams: r.number_of_teams,
    createdAt: r.created_at,
  }));
}

async function deleteRoom(roomCode) {
  const room = await getRoomByCode(roomCode);
  await db.query('DELETE FROM auction_rooms WHERE id = $1', [room.id]);
  return { deleted: true, roomCode: room.room_code };
}

module.exports = {
  createRoom,
  getRoomByCode,
  verifyHostLogin,
  deleteRoom,
  updateTeamCount,
  saveTeamsSetup,
  confirmTeamsAndContinue,
  getTeamsForHost,
  getTeamsPublic,
  verifyCaptainCredentials,
  getTeamSquad,
  getAuctionResults,
  listRecentRooms,
};
