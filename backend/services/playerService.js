const db = require('../config/database');
const { getRoomByCode } = require('./roomService');
const {
  PLAYER_ROLES,
  generateUuid,
  normalizePlayerName,
  sanitizeText,
} = require('./utils');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function validatePlayerInput({ playerName, role, basePriceLakhs, nationality, age, description }) {
  const cleanName = sanitizeText(playerName, 120);
  if (!cleanName || cleanName.length < 2) {
    throw httpError(400, 'Player full name must be at least 2 characters.');
  }
  if (!PLAYER_ROLES.includes(role)) {
    throw httpError(400, `Invalid player role. Must be one of: ${PLAYER_ROLES.join(', ')}.`);
  }
  const basePrice = Math.round(Number(basePriceLakhs));
  if (!Number.isFinite(basePrice) || basePrice < 5 || basePrice > 10000) {
    throw httpError(400, 'Base price must be between ₹5 Lakhs and ₹100 Crore.');
  }
  let parsedAge = null;
  if (age !== undefined && age !== null && String(age).trim() !== '') {
    parsedAge = Number(age);
    if (!Number.isInteger(parsedAge) || parsedAge < 14 || parsedAge > 65) {
      throw httpError(400, 'Player age must be between 14 and 65.');
    }
  }
  return {
    playerName: cleanName,
    normalizedName: normalizePlayerName(cleanName),
    role,
    basePriceLakhs: basePrice,
    nationality: nationality ? sanitizeText(nationality, 64) : null,
    age: parsedAge,
    description: description ? sanitizeText(description, 500) : null,
  };
}

async function getCaptainDashboard(roomCode, captainId, teamId) {
  const room = await getRoomByCode(roomCode);
  const teamRes = await db.query(
    `SELECT t.*, c.captain_name, c.username AS captain_username
     FROM teams t
     JOIN captains c ON c.team_id = t.id
     WHERE t.auction_room_id = $1 AND t.id = $2 AND c.id = $3`,
    [room.id, teamId, captainId]
  );
  if (teamRes.rows.length === 0) {
    throw httpError(403, 'Captain does not belong to this team or room.');
  }
  const team = teamRes.rows[0];

  const poolRes = await db.query(
    `SELECT p.*, app.auction_order, app.pool_status
     FROM players p
     LEFT JOIN auction_player_pool app ON app.player_id = p.id
     WHERE p.auction_room_id = $1
     ORDER BY app.auction_order ASC, p.created_at DESC`,
    [room.id]
  );

  const squadRes = await db.query(
    `SELECT p.id, p.player_name, p.role, p.base_price_lakhs, p.photo_url, p.nationality,
            ts.purchase_price_lakhs, ts.acquired_at
     FROM team_squads ts
     JOIN players p ON p.id = ts.player_id
     WHERE ts.auction_room_id = $1 AND ts.team_id = $2
     ORDER BY ts.acquired_at ASC`,
    [room.id, team.id]
  );

  return {
    room: {
      id: room.id,
      roomCode: room.room_code,
      roomName: room.room_name,
      auctionStatus: room.auction_status,
      registrationLocked: room.registration_locked,
      teamsConfirmed: room.teams_confirmed,
      startingPurseLakhs: Number(room.starting_purse_lakhs),
    },
    team: {
      id: team.id,
      teamName: team.team_name,
      shortCode: team.team_short_code,
      teamColor: team.team_color,
      teamLogoUrl: team.team_logo_url,
      captainName: team.captain_name,
      captainUsername: team.captain_username,
      startingPurseLakhs: Number(team.starting_purse_lakhs),
      remainingPurseLakhs: Number(team.remaining_purse_lakhs),
      totalSpendingLakhs: Number(team.total_spending_lakhs),
      playersPurchasedCount: Number(team.players_purchased_count),
      poolPlayersCount: poolRes.rows.length,
      shareToken: team.share_token,
    },
    poolPlayers: poolRes.rows.map(formatPlayerRow),
    purchasedSquad: squadRes.rows.map((s) => ({
      id: s.id,
      playerName: s.player_name,
      role: s.role,
      basePriceLakhs: Number(s.base_price_lakhs),
      purchasePriceLakhs: Number(s.purchase_price_lakhs),
      photoUrl: s.photo_url,
      nationality: s.nationality,
      acquiredAt: s.acquired_at,
    })),
  };
}

async function registerPlayerByHost(roomCode, payload) {
  const room = await getRoomByCode(roomCode);
  if (!room.teams_confirmed) {
    throw httpError(400, 'Confirm participating teams before registering players.');
  }
  if (room.registration_locked) {
    throw httpError(403, 'Player registration is currently locked. Unlock registration to add players.');
  }
  if (['completed'].includes(room.auction_status)) {
    throw httpError(400, 'Cannot register players after the auction is completed.');
  }

  const clean = validatePlayerInput(payload);
  const photoUrl = payload.photoUrl ? sanitizeText(payload.photoUrl, 500) : null;

  const dupRes = await db.query(
    'SELECT id FROM players WHERE auction_room_id = $1 AND normalized_name = $2',
    [room.id, clean.normalizedName]
  );
  if (dupRes.rows.length > 0) {
    throw httpError(409, `Player "${clean.playerName}" is already registered in this auction room.`);
  }

  const playerId = generateUuid();
  const poolId = generateUuid();

  const created = await db.transaction(async (tx) => {
    const orderRes = await tx.query(
      'SELECT COALESCE(MAX(auction_order), 0)::int AS max_order FROM auction_player_pool WHERE auction_room_id = $1',
      [room.id]
    );
    const nextOrder = orderRes.rows[0].max_order + 1;

    await tx.query(
      `INSERT INTO players (
        id, auction_room_id, player_name, normalized_name, role, base_price_lakhs,
        photo_url, nationality, age, description, registered_by_captain_id, registered_for_team_id,
        auction_status
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NULL, NULL, 'pending')`,
      [
        playerId,
        room.id,
        clean.playerName,
        clean.normalizedName,
        clean.role,
        clean.basePriceLakhs,
        photoUrl,
        clean.nationality,
        clean.age,
        clean.description,
      ]
    );

    await tx.query(
      `INSERT INTO auction_player_pool (
        id, auction_room_id, player_id, auction_order, pool_status, round_number
      ) VALUES ($1, $2, $3, $4, 'queued', 1)`,
      [poolId, room.id, playerId, nextOrder]
    );

    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, payload_json)
       VALUES ($1, $2, 'PLAYER_REGISTERED', 'host', $3, $4::jsonb)`,
      [
        generateUuid(),
        room.id,
        playerId,
        JSON.stringify({
          playerName: clean.playerName,
          role: clean.role,
          basePriceLakhs: clean.basePriceLakhs,
        }),
      ]
    );

    const res = await tx.query(
      `SELECT p.*, app.auction_order, app.pool_status
       FROM players p
       LEFT JOIN auction_player_pool app ON app.player_id = p.id
       WHERE p.id = $1`,
      [playerId]
    );
    return formatPlayerRow(res.rows[0]);
  });

  return created;
}

async function updatePlayerByHost(roomCode, playerId, payload) {
  const room = await getRoomByCode(roomCode);
  if (room.registration_locked) {
    throw httpError(403, 'Player registration is locked. Reopen registration to edit players.');
  }
  if (['completed'].includes(room.auction_status)) {
    throw httpError(400, 'Cannot edit players after auction is completed.');
  }

  const existingRes = await db.query(
    'SELECT * FROM players WHERE id = $1 AND auction_room_id = $2',
    [playerId, room.id]
  );
  if (existingRes.rows.length === 0) {
    throw httpError(404, 'Player not found.');
  }
  const existing = existingRes.rows[0];
  if (existing.auction_status === 'sold' || existing.auction_status === 'live') {
    throw httpError(400, 'Cannot edit a player who is currently live or already sold.');
  }

  const clean = validatePlayerInput({
    playerName: payload.playerName ?? existing.player_name,
    role: payload.role ?? existing.role,
    basePriceLakhs: payload.basePriceLakhs ?? existing.base_price_lakhs,
    nationality: payload.nationality !== undefined ? payload.nationality : existing.nationality,
    age: payload.age !== undefined ? payload.age : existing.age,
    description: payload.description !== undefined ? payload.description : existing.description,
  });

  const photoUrl = payload.photoUrl !== undefined
    ? (payload.photoUrl ? sanitizeText(payload.photoUrl, 500) : null)
    : existing.photo_url;

  const dupRes = await db.query(
    'SELECT id FROM players WHERE auction_room_id = $1 AND normalized_name = $2 AND id <> $3',
    [room.id, clean.normalizedName, playerId]
  );
  if (dupRes.rows.length > 0) {
    throw httpError(409, `Another player named "${clean.playerName}" already exists in this room.`);
  }

  await db.query(
    `UPDATE players
     SET player_name = $1, normalized_name = $2, role = $3, base_price_lakhs = $4,
         photo_url = $5, nationality = $6, age = $7, description = $8, updated_at = NOW()
     WHERE id = $9`,
    [
      clean.playerName,
      clean.normalizedName,
      clean.role,
      clean.basePriceLakhs,
      photoUrl,
      clean.nationality,
      clean.age,
      clean.description,
      playerId,
    ]
  );

  const updated = await db.query(
    `SELECT p.*, app.auction_order, app.pool_status
     FROM players p
     LEFT JOIN auction_player_pool app ON app.player_id = p.id
     WHERE p.id = $1`,
    [playerId]
  );
  return formatPlayerRow(updated.rows[0]);
}

async function deletePlayerByHost(roomCode, playerId) {
  const room = await getRoomByCode(roomCode);
  if (room.registration_locked) {
    throw httpError(403, 'Player registration is locked. Reopen registration to remove players.');
  }

  const existingRes = await db.query(
    'SELECT * FROM players WHERE id = $1 AND auction_room_id = $2',
    [playerId, room.id]
  );
  if (existingRes.rows.length === 0) {
    throw httpError(404, 'Player not found.');
  }
  const existing = existingRes.rows[0];
  if (existing.auction_status === 'sold' || existing.auction_status === 'live') {
    throw httpError(400, 'Cannot delete a player who is currently live or already sold.');
  }

  await db.query('DELETE FROM players WHERE id = $1', [playerId]);
  return { deleted: true, playerId };
}

async function getConsolidatedPool(roomCode) {
  const room = await getRoomByCode(roomCode);
  const res = await db.query(
    `SELECT p.*, app.auction_order, app.pool_status, app.round_number,
            rt.team_name AS registered_by_team_name, rt.team_color AS registered_by_team_color,
            c.captain_name AS registered_by_captain_name,
            st.team_name AS sold_to_team_name, st.team_color AS sold_to_team_color
     FROM players p
     JOIN auction_player_pool app ON app.player_id = p.id
     LEFT JOIN teams rt ON rt.id = p.registered_for_team_id
     LEFT JOIN captains c ON c.id = p.registered_by_captain_id
     LEFT JOIN teams st ON st.id = p.sold_to_team_id
     WHERE p.auction_room_id = $1
     ORDER BY app.auction_order ASC, p.created_at ASC`,
    [room.id]
  );

  const players = res.rows.map((r) => ({
    ...formatPlayerRow(r),
    registeredByTeamName: r.registered_by_team_name || 'Host Pool',
    registeredByTeamColor: r.registered_by_team_color || '#f59e0b',
    registeredByCaptainName: r.registered_by_captain_name || room.host_name,
    soldToTeamName: r.sold_to_team_name,
    soldToTeamColor: r.sold_to_team_color,
    roundNumber: Number(r.round_number || 1),
  }));

  const stats = {
    total: players.length,
    batters: players.filter((p) => p.role === 'Batter').length,
    bowlers: players.filter((p) => p.role === 'Bowler').length,
    allRounders: players.filter((p) => p.role === 'All-Rounder').length,
    wicketkeepers: players.filter((p) => p.role === 'Batter-Wicketkeeper').length,
    pending: players.filter((p) => p.auctionStatus === 'pending' || p.auctionStatus === 'live').length,
    sold: players.filter((p) => p.auctionStatus === 'sold').length,
    unsold: players.filter((p) => p.auctionStatus === 'unsold').length,
  };

  return { room, players, stats };
}

async function setRegistrationLock(roomCode, locked) {
  const room = await getRoomByCode(roomCode);
  const nextStatus = locked
    ? (room.auction_status === 'registration_open' ? 'registration_locked' : room.auction_status)
    : (room.auction_status === 'registration_locked' || room.auction_status === 'lobby' ? 'registration_open' : room.auction_status);

  await db.transaction(async (tx) => {
    await tx.query(
      'UPDATE auction_rooms SET registration_locked = $1, auction_status = $2, updated_at = NOW() WHERE id = $3',
      [Boolean(locked), nextStatus, room.id]
    );
    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
       VALUES ($1, $2, $3, 'host', '{}'::jsonb)`,
      [generateUuid(), room.id, locked ? 'REGISTRATION_LOCKED' : 'REGISTRATION_REOPENED']
    );
  });

  return getRoomByCode(roomCode);
}

async function randomizePoolOrder(roomCode) {
  const room = await getRoomByCode(roomCode);
  await db.transaction(async (tx) => {
    const res = await tx.query(
      `SELECT id FROM auction_player_pool
       WHERE auction_room_id = $1 AND pool_status = 'queued'`,
      [room.id]
    );
    const ids = res.rows.map((r) => r.id);
    for (let i = ids.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    for (let i = 0; i < ids.length; i += 1) {
      await tx.query(
        'UPDATE auction_player_pool SET auction_order = $1, updated_at = NOW() WHERE id = $2',
        [i + 1, ids[i]]
      );
    }
  });
  return getConsolidatedPool(roomCode);
}

async function moveToLobby(roomCode) {
  const room = await getRoomByCode(roomCode);
  const poolRes = await db.query(
    'SELECT COUNT(*)::int AS count FROM players WHERE auction_room_id = $1',
    [room.id]
  );
  if (poolRes.rows[0].count === 0) {
    throw httpError(400, 'At least one player must be registered before opening the auction lobby.');
  }
  await db.query(
    `UPDATE auction_rooms
     SET registration_locked = true,
         auction_status = CASE WHEN auction_status IN ('setup', 'teams_confirmed', 'registration_open', 'registration_locked') THEN 'lobby' ELSE auction_status END,
         updated_at = NOW()
     WHERE id = $1`,
    [room.id]
  );
  return getRoomByCode(roomCode);
}

function formatPlayerRow(row) {
  return {
    id: row.id,
    playerName: row.player_name,
    role: row.role,
    basePriceLakhs: Number(row.base_price_lakhs),
    photoUrl: row.photo_url,
    nationality: row.nationality,
    age: row.age,
    description: row.description,
    registeredByCaptainId: row.registered_by_captain_id,
    registeredForTeamId: row.registered_for_team_id,
    auctionStatus: row.auction_status,
    soldPriceLakhs: row.sold_price_lakhs !== null ? Number(row.sold_price_lakhs) : null,
    soldToTeamId: row.sold_to_team_id,
    soldAt: row.sold_at,
    auctionOrder: row.auction_order !== undefined ? Number(row.auction_order) : null,
    poolStatus: row.pool_status || null,
  };
}

module.exports = {
  getCaptainDashboard,
  registerPlayerByHost,
  updatePlayerByHost,
  deletePlayerByHost,
  getConsolidatedPool,
  setRegistrationLock,
  randomizePoolOrder,
  moveToLobby,
  formatPlayerRow,
};
