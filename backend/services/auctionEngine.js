const db = require('../config/database');
const { broadcastSupabaseEvent } = require('../config/supabase');
const { getRoomByCode, getTeamsPublic, getAuctionResults } = require('./roomService');
const { getConsolidatedPool } = require('./playerService');
const {
  generateUuid,
  computeMinNextBidLakhs,
  parseBidProgression,
  formatLakhs,
} = require('./utils');

let ioRef = null;
const roomQueues = new Map();
const roomTimers = new Map();
const autoNextTimers = new Map();
const pausedRemainingByRoom = new Map();

const AUTO_NEXT_DELAY_MS = process.env.NODE_ENV === 'test' ? 2500 : 2600;

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function setSocketIo(io) {
  ioRef = io;
}

function withRoomLock(roomCode, fn) {
  const key = String(roomCode).toUpperCase();
  const prev = roomQueues.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  roomQueues.set(key, next.catch(() => {}));
  return next;
}

function clearRoomTimer(roomCode) {
  const key = String(roomCode).toUpperCase();
  const existing = roomTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    roomTimers.delete(key);
  }
}

function clearAutoNextTimer(roomCode) {
  const key = String(roomCode).toUpperCase();
  const existing = autoNextTimers.get(key);
  if (existing) {
    clearTimeout(existing);
    autoNextTimers.delete(key);
  }
}

function scheduleAutoNextPlayer(roomCode, delayMs = AUTO_NEXT_DELAY_MS) {
  const key = String(roomCode).toUpperCase();
  clearAutoNextTimer(key);
  const handle = setTimeout(() => {
    autoNextTimers.delete(key);
    withRoomLock(key, async () => {
      const room = await getRoomByCode(key);
      if (room.auction_status !== 'live' || room.current_player_id) return;
      const nextPlayer = await selectNextPlayerInternal(key, null);
      await broadcastFullState(key);
      if (!nextPlayer) {
        emitToRoom(key, 'auction:pool_exhausted', { roomCode: key });
      }
    }).catch((err) => {
      console.error(`[auctionEngine] auto-next error for ${key}:`, err);
    });
  }, delayMs);
  if (handle.unref) handle.unref();
  autoNextTimers.set(key, handle);
}

function scheduleRoomTimer(roomCode, timerEndsAt) {
  const key = String(roomCode).toUpperCase();
  clearRoomTimer(key);
  if (!timerEndsAt) return;
  const delayMs = Math.max(0, new Date(timerEndsAt).getTime() - Date.now());
  const handle = setTimeout(() => {
    roomTimers.delete(key);
    handleTimerExpired(key).catch((err) => {
      console.error(`[auctionEngine] timer expiry error for ${key}:`, err);
    });
  }, delayMs);
  if (handle.unref) handle.unref();
  roomTimers.set(key, handle);
}

function getSpectatorCount(roomCode) {
  if (!ioRef) return 0;
  const room = ioRef.sockets.adapter.rooms.get(`spectators:${String(roomCode).toUpperCase()}`);
  return room ? room.size : 0;
}

function emitToRoom(roomCode, event, payload) {
  const code = String(roomCode).toUpperCase();
  if (ioRef) {
    ioRef.to(`room:${code}`).emit(event, payload);
  }
  broadcastSupabaseEvent(code, event, payload);
}

async function getAuctionState(roomCode) {
  const code = String(roomCode).toUpperCase();
  const room = await getRoomByCode(code);
  const teams = await getTeamsPublic(room.id);
  const { players, stats } = await getConsolidatedPool(code);

  const currentPlayer = room.current_player_id
    ? players.find((p) => p.id === room.current_player_id) || null
    : null;

  const progression = parseBidProgression(room.bid_increments_json);
  const currentHighestBidLakhs = room.current_highest_bid_lakhs !== null
    ? Number(room.current_highest_bid_lakhs)
    : null;

  const minNextBidLakhs = currentPlayer
    ? computeMinNextBidLakhs(currentHighestBidLakhs, currentPlayer.basePriceLakhs, progression)
    : null;

  const leadingTeam = room.current_leading_team_id
    ? teams.find((t) => t.id === room.current_leading_team_id) || null
    : null;

  const bidsQuery = currentPlayer
    ? await db.query(
        `SELECT b.id, b.bid_amount_lakhs, b.created_at,
                t.id AS team_id, t.team_name, t.team_short_code, t.team_color, t.team_logo_url,
                c.captain_name
         FROM bids b
         JOIN teams t ON t.id = b.team_id
         JOIN captains c ON c.id = b.captain_id
         WHERE b.auction_room_id = $1 AND b.player_id = $2 AND b.is_valid = true
         ORDER BY b.created_at DESC
         LIMIT 25`,
        [room.id, currentPlayer.id]
      )
    : await db.query(
        `SELECT b.id, b.bid_amount_lakhs, b.created_at,
                t.id AS team_id, t.team_name, t.team_short_code, t.team_color, t.team_logo_url,
                c.captain_name, p.player_name
         FROM bids b
         JOIN teams t ON t.id = b.team_id
         JOIN captains c ON c.id = b.captain_id
         JOIN players p ON p.id = b.player_id
         WHERE b.auction_room_id = $1 AND b.is_valid = true
         ORDER BY b.created_at DESC
         LIMIT 25`,
        [room.id]
      );

  const eventsRes = await db.query(
    `SELECT e.id, e.event_type, e.actor_role, e.payload_json, e.created_at,
            p.player_name, t.team_name, t.team_color
     FROM auction_events e
     LEFT JOIN players p ON p.id = e.player_id
     LEFT JOIN teams t ON t.id = e.team_id
     WHERE e.auction_room_id = $1
     ORDER BY e.created_at DESC
     LIMIT 30`,
    [room.id]
  );

  const enrichedTeams = teams.map((t) => ({
    ...t,
    maxAffordableBidLakhs: t.remainingPurseLakhs,
    canAffordMinBid: minNextBidLakhs !== null ? t.remainingPurseLakhs >= minNextBidLakhs : true,
    isLeading: leadingTeam ? leadingTeam.id === t.id : false,
  }));

  return {
    room: {
      id: room.id,
      roomCode: room.room_code,
      roomName: room.room_name,
      hostName: room.host_name,
      auctionStatus: room.auction_status,
      numberOfTeams: room.number_of_teams,
      startingPurseLakhs: Number(room.starting_purse_lakhs),
      bidTimerSeconds: Number(room.bid_timer_seconds),
      bidIncrements: progression,
      autoConfirmOnTimer: Boolean(room.auto_confirm_on_timer),
      registrationLocked: Boolean(room.registration_locked),
      teamsConfirmed: Boolean(room.teams_confirmed),
      spectatorLinkToken: room.spectator_link_token,
      currentPlayerId: room.current_player_id,
      currentHighestBidLakhs,
      currentLeadingTeamId: room.current_leading_team_id,
      timerEndsAt: room.timer_ends_at ? new Date(room.timer_ends_at).toISOString() : null,
      pausedRemainingMs: pausedRemainingByRoom.get(code) || null,
      serverNow: new Date().toISOString(),
    },
    teams: enrichedTeams,
    currentPlayer: currentPlayer
      ? {
          ...currentPlayer,
          minNextBidLakhs,
        }
      : null,
    leadingTeam,
    recentBids: bidsQuery.rows.map((b) => ({
      id: b.id,
      bidAmountLakhs: Number(b.bid_amount_lakhs),
      createdAt: b.created_at,
      teamId: b.team_id,
      teamName: b.team_name,
      teamShortCode: b.team_short_code,
      teamColor: b.team_color,
      teamLogoUrl: b.team_logo_url,
      captainName: b.captain_name,
      playerName: b.player_name || (currentPlayer ? currentPlayer.playerName : ''),
    })),
    recentEvents: eventsRes.rows.map((e) => ({
      id: e.id,
      eventType: e.event_type,
      actorRole: e.actor_role,
      payload: e.payload_json,
      playerName: e.player_name,
      teamName: e.team_name,
      teamColor: e.team_color,
      createdAt: e.created_at,
    })),
    poolStats: stats,
    queuedPlayers: players.filter((p) => p.auctionStatus === 'pending'),
    unsoldPlayers: players.filter((p) => p.auctionStatus === 'unsold'),
    soldPlayers: players.filter((p) => p.auctionStatus === 'sold'),
    spectatorCount: getSpectatorCount(code),
  };
}

async function broadcastFullState(roomCode) {
  const state = await getAuctionState(roomCode);
  emitToRoom(roomCode, 'auction:state', state);
  return state;
}

async function handleTimerExpired(roomCode) {
  return withRoomLock(roomCode, async () => {
    const room = await getRoomByCode(roomCode);
    if (room.auction_status !== 'live' || !room.current_player_id) return;

    emitToRoom(roomCode, 'auction:timer_expired', {
      roomCode,
      playerId: room.current_player_id,
      hasLeadingBid: Boolean(room.current_leading_team_id),
      highestBidLakhs: room.current_highest_bid_lakhs ? Number(room.current_highest_bid_lakhs) : null,
    });

    if (room.auto_confirm_on_timer) {
      if (room.current_leading_team_id) {
        await settleSoldInternal(roomCode);
      } else {
        await settleUnsoldInternal(roomCode);
      }
    }
  });
}

async function updateAuctionSettings(roomCode, { bidTimerSeconds, bidIncrements, autoConfirmOnTimer }) {
  return withRoomLock(roomCode, async () => {
    const room = await getRoomByCode(roomCode);
    const timerSec = bidTimerSeconds !== undefined ? Number(bidTimerSeconds) : room.bid_timer_seconds;
    if (!Number.isInteger(timerSec) || timerSec < 5 || timerSec > 120) {
      throw httpError(400, 'Bid timer must be between 5 and 120 seconds.');
    }
    const increments = bidIncrements !== undefined
      ? parseBidProgression(bidIncrements)
      : parseBidProgression(room.bid_increments_json);
    const autoConfirm = autoConfirmOnTimer !== undefined
      ? Boolean(autoConfirmOnTimer)
      : Boolean(room.auto_confirm_on_timer);

    await db.query(
      `UPDATE auction_rooms
       SET bid_timer_seconds = $1, bid_increments_json = $2::jsonb, auto_confirm_on_timer = $3, updated_at = NOW()
       WHERE id = $4`,
      [timerSec, JSON.stringify(increments), autoConfirm, room.id]
    );
    return broadcastFullState(roomCode);
  });
}

async function startAuction(roomCode) {
  return withRoomLock(roomCode, async () => {
    const room = await getRoomByCode(roomCode);
    if (!room.teams_confirmed) {
      throw httpError(400, 'Teams must be confirmed before starting the auction.');
    }
    if (room.auction_status === 'completed') {
      throw httpError(400, 'This auction is already completed.');
    }

    const poolCountRes = await db.query(
      'SELECT COUNT(*)::int AS count FROM players WHERE auction_room_id = $1',
      [room.id]
    );
    if (poolCountRes.rows[0].count === 0) {
      throw httpError(400, 'Cannot start auction with zero registered players.');
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE auction_rooms
         SET registration_locked = true, auction_status = 'live', updated_at = NOW()
         WHERE id = $1`,
        [room.id]
      );
      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
         VALUES ($1, $2, 'AUCTION_STARTED', 'host', '{}'::jsonb)`,
        [generateUuid(), room.id]
      );
    });

    // If no active player yet, automatically load the next queued player
    const updated = await getRoomByCode(roomCode);
    if (!updated.current_player_id) {
      await selectNextPlayerInternal(roomCode, null);
    }

    return broadcastFullState(roomCode);
  });
}

async function pauseAuction(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    const room = await getRoomByCode(code);
    if (room.auction_status !== 'live') {
      throw httpError(400, 'Auction is not currently live.');
    }
    clearRoomTimer(code);
    clearAutoNextTimer(code);
    if (room.timer_ends_at) {
      const rem = Math.max(1000, new Date(room.timer_ends_at).getTime() - Date.now());
      pausedRemainingByRoom.set(code, rem);
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE auction_rooms SET auction_status = 'paused', timer_ends_at = NULL, updated_at = NOW() WHERE id = $1`,
        [room.id]
      );
      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
         VALUES ($1, $2, 'AUCTION_PAUSED', 'host', '{}'::jsonb)`,
        [generateUuid(), room.id]
      );
    });

    return broadcastFullState(code);
  });
}

async function resumeAuction(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    const room = await getRoomByCode(code);
    if (room.auction_status !== 'paused') {
      throw httpError(400, 'Auction is not paused.');
    }

    const remMs = pausedRemainingByRoom.get(code) || Number(room.bid_timer_seconds) * 1000;
    pausedRemainingByRoom.delete(code);
    const timerEndsAt = room.current_player_id ? new Date(Date.now() + remMs) : null;

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE auction_rooms SET auction_status = 'live', timer_ends_at = $1, updated_at = NOW() WHERE id = $2`,
        [timerEndsAt, room.id]
      );
      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
         VALUES ($1, $2, 'AUCTION_RESUMED', 'host', '{}'::jsonb)`,
        [generateUuid(), room.id]
      );
    });

    if (timerEndsAt) {
      scheduleRoomTimer(code, timerEndsAt);
    }

    return broadcastFullState(code);
  });
}

async function selectNextPlayerInternal(roomCode, explicitPlayerId) {
  const code = String(roomCode).toUpperCase();
  const room = await getRoomByCode(code);
  if (room.auction_status === 'completed') {
    throw httpError(400, 'Auction is already completed.');
  }

  let nextPlayerRow = null;
  if (explicitPlayerId) {
    const res = await db.query(
      `SELECT p.*, app.pool_status
       FROM players p
       JOIN auction_player_pool app ON app.player_id = p.id
       WHERE p.auction_room_id = $1 AND p.id = $2`,
      [room.id, explicitPlayerId]
    );
    if (res.rows.length === 0) {
      throw httpError(404, 'Selected player not found in this room.');
    }
    if (res.rows[0].auction_status === 'sold') {
      throw httpError(400, 'This player has already been sold.');
    }
    nextPlayerRow = res.rows[0];
  } else {
    const res = await db.query(
      `SELECT p.*, app.pool_status
       FROM players p
       JOIN auction_player_pool app ON app.player_id = p.id
       WHERE p.auction_room_id = $1 AND p.auction_status = 'pending'
       ORDER BY app.auction_order ASC, p.created_at ASC
       LIMIT 1`,
      [room.id]
    );
    if (res.rows.length === 0) {
      // No pending players left
      clearRoomTimer(code);
      await db.query(
        `UPDATE auction_rooms
         SET current_player_id = NULL, current_highest_bid_lakhs = NULL,
             current_leading_team_id = NULL, current_leading_captain_id = NULL,
             timer_ends_at = NULL, updated_at = NOW()
         WHERE id = $1`,
        [room.id]
      );
      return null;
    }
    nextPlayerRow = res.rows[0];
  }

  const timerEndsAt = room.auction_status === 'live'
    ? new Date(Date.now() + Number(room.bid_timer_seconds) * 1000)
    : null;

  await db.transaction(async (tx) => {
    // If another player was previously marked live without settling, return them to pending
    if (room.current_player_id && room.current_player_id !== nextPlayerRow.id) {
      await tx.query(
        `UPDATE players SET auction_status = 'pending', updated_at = NOW()
         WHERE id = $1 AND auction_status = 'live'`,
        [room.current_player_id]
      );
      await tx.query(
        `UPDATE auction_player_pool SET pool_status = 'queued', updated_at = NOW()
         WHERE player_id = $1 AND pool_status = 'active'`,
        [room.current_player_id]
      );
    }

    await tx.query(
      `UPDATE players SET auction_status = 'live', updated_at = NOW() WHERE id = $1`,
      [nextPlayerRow.id]
    );
    await tx.query(
      `UPDATE auction_player_pool SET pool_status = 'active', updated_at = NOW() WHERE player_id = $1`,
      [nextPlayerRow.id]
    );
    await tx.query(
      `UPDATE auction_rooms
       SET current_player_id = $1,
           current_highest_bid_lakhs = NULL,
           current_leading_team_id = NULL,
           current_leading_captain_id = NULL,
           timer_ends_at = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [nextPlayerRow.id, timerEndsAt, room.id]
    );
    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, payload_json)
       VALUES ($1, $2, 'PLAYER_ON_STAGE', 'host', $3, $4::jsonb)`,
      [
        generateUuid(),
        room.id,
        nextPlayerRow.id,
        JSON.stringify({
          playerName: nextPlayerRow.player_name,
          role: nextPlayerRow.role,
          basePriceLakhs: Number(nextPlayerRow.base_price_lakhs),
        }),
      ]
    );
  });

  if (timerEndsAt) {
    scheduleRoomTimer(code, timerEndsAt);
  }
  return nextPlayerRow;
}

async function selectNextPlayer(roomCode, explicitPlayerId = null) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    clearAutoNextTimer(code);
    const nextPlayer = await selectNextPlayerInternal(code, explicitPlayerId);
    const state = await broadcastFullState(code);
    if (!nextPlayer) {
      emitToRoom(code, 'auction:pool_exhausted', { roomCode: code });
    }
    return state;
  });
}

async function resetPlayerTimer(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    const room = await getRoomByCode(code);
    if (!room.current_player_id) {
      throw httpError(400, 'No active player on the auction stage.');
    }
    if (room.auction_status !== 'live') {
      throw httpError(400, 'Auction must be live to reset the timer.');
    }
    const timerEndsAt = new Date(Date.now() + Number(room.bid_timer_seconds) * 1000);
    await db.query(
      'UPDATE auction_rooms SET timer_ends_at = $1, updated_at = NOW() WHERE id = $2',
      [timerEndsAt, room.id]
    );
    scheduleRoomTimer(code, timerEndsAt);
    return broadcastFullState(code);
  });
}

async function placeBid({ roomCode, captainId, teamId, bidAmountLakhs }) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    const room = await getRoomByCode(code);

    if (room.auction_status !== 'live') {
      throw httpError(400, 'Auction is not currently live.');
    }
    if (!room.current_player_id) {
      throw httpError(400, 'No player is currently active on stage.');
    }
    if (room.timer_ends_at && Date.now() > new Date(room.timer_ends_at).getTime() + 500) {
      throw httpError(400, 'Bidding countdown has ended. Waiting for host confirmation.');
    }

    // Verify captain & team authorization inside DB
    const capRes = await db.query(
      `SELECT c.id AS captain_id, c.captain_name, c.team_id,
              t.team_name, t.team_short_code, t.team_color, t.team_logo_url, t.remaining_purse_lakhs
       FROM captains c
       JOIN teams t ON t.id = c.team_id
       WHERE c.id = $1 AND c.team_id = $2 AND c.auction_room_id = $3`,
      [captainId, teamId, room.id]
    );
    if (capRes.rows.length === 0) {
      throw httpError(403, 'Unauthorized captain or team for this auction room.');
    }
    const bidder = capRes.rows[0];

    if (room.current_leading_team_id === bidder.team_id) {
      throw httpError(400, 'Your team already holds the highest bid.');
    }

    const playerRes = await db.query(
      'SELECT * FROM players WHERE id = $1 AND auction_room_id = $2',
      [room.current_player_id, room.id]
    );
    if (playerRes.rows.length === 0) {
      throw httpError(404, 'Active player not found.');
    }
    const player = playerRes.rows[0];
    if (player.auction_status === 'sold') {
      throw httpError(400, 'This player has already been sold.');
    }

    const currentHighest = room.current_highest_bid_lakhs !== null
      ? Number(room.current_highest_bid_lakhs)
      : null;

    const minNextBid = computeMinNextBidLakhs(
      currentHighest,
      Number(player.base_price_lakhs),
      room.bid_increments_json
    );

    const requestedBid = bidAmountLakhs !== undefined && bidAmountLakhs !== null
      ? Math.round(Number(bidAmountLakhs))
      : minNextBid;

    if (!Number.isFinite(requestedBid) || requestedBid < minNextBid) {
      throw httpError(400, `Minimum valid next bid is ${formatLakhs(minNextBid)}.`);
    }

    const remainingPurse = Number(bidder.remaining_purse_lakhs);
    if (requestedBid > remainingPurse) {
      throw httpError(
        400,
        `Insufficient virtual purse. Remaining: ${formatLakhs(remainingPurse)}, bid: ${formatLakhs(requestedBid)}.`
      );
    }

    const newTimerEndsAt = new Date(Date.now() + Number(room.bid_timer_seconds) * 1000);
    const bidId = generateUuid();

    await db.transaction(async (tx) => {
      // Double-check duplicate squad acquisition prevention
      const dupSquad = await tx.query(
        'SELECT id FROM team_squads WHERE player_id = $1',
        [player.id]
      );
      if (dupSquad.rows.length > 0) {
        throw httpError(409, 'Player has already been acquired by a team.');
      }

      await tx.query(
        `INSERT INTO bids (id, auction_room_id, player_id, team_id, captain_id, bid_amount_lakhs, is_valid)
         VALUES ($1, $2, $3, $4, $5, $6, true)`,
        [bidId, room.id, player.id, bidder.team_id, bidder.captain_id, requestedBid]
      );

      await tx.query(
        `UPDATE auction_rooms
         SET current_highest_bid_lakhs = $1,
             current_leading_team_id = $2,
             current_leading_captain_id = $3,
             timer_ends_at = $4,
             updated_at = NOW()
         WHERE id = $5`,
        [requestedBid, bidder.team_id, bidder.captain_id, newTimerEndsAt, room.id]
      );

      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, actor_id, player_id, team_id, payload_json)
         VALUES ($1, $2, 'BID_PLACED', 'captain', $3, $4, $5, $6::jsonb)`,
        [
          generateUuid(),
          room.id,
          bidder.captain_id,
          player.id,
          bidder.team_id,
          JSON.stringify({
            bidAmountLakhs: requestedBid,
            formattedAmount: formatLakhs(requestedBid),
            teamName: bidder.team_name,
            captainName: bidder.captain_name,
            playerName: player.player_name,
          }),
        ]
      );
    });

    scheduleRoomTimer(code, newTimerEndsAt);

    emitToRoom(code, 'auction:bid', {
      bidId,
      roomCode: code,
      playerId: player.id,
      playerName: player.player_name,
      teamId: bidder.team_id,
      teamName: bidder.team_name,
      teamShortCode: bidder.team_short_code,
      teamColor: bidder.team_color,
      captainName: bidder.captain_name,
      bidAmountLakhs: requestedBid,
      timerEndsAt: newTimerEndsAt.toISOString(),
    });

    return broadcastFullState(code);
  });
}

async function settleSoldInternal(roomCode) {
  const code = String(roomCode).toUpperCase();
  const room = await getRoomByCode(code);
  if (!room.current_player_id) {
    throw httpError(400, 'No active player on stage to mark as SOLD.');
  }
  if (!room.current_leading_team_id || !room.current_highest_bid_lakhs) {
    throw httpError(400, 'Cannot mark SOLD without a valid highest bid. Mark UNSOLD instead.');
  }

  clearRoomTimer(code);
  pausedRemainingByRoom.delete(code);

  const soldPrice = Number(room.current_highest_bid_lakhs);
  const winningTeamId = room.current_leading_team_id;
  const playerId = room.current_player_id;

  const saleSummary = await db.transaction(async (tx) => {
    const teamRes = await tx.query(
      'SELECT * FROM teams WHERE id = $1 AND auction_room_id = $2 FOR UPDATE',
      [winningTeamId, room.id]
    );
    if (teamRes.rows.length === 0) {
      throw httpError(404, 'Winning team not found.');
    }
    const team = teamRes.rows[0];
    if (Number(team.remaining_purse_lakhs) < soldPrice) {
      throw httpError(400, 'Winning team has insufficient remaining purse.');
    }

    const playerRes = await tx.query(
      'SELECT * FROM players WHERE id = $1 AND auction_room_id = $2 FOR UPDATE',
      [playerId, room.id]
    );
    const player = playerRes.rows[0];
    if (!player || player.auction_status === 'sold') {
      throw httpError(409, 'Player is already marked as sold.');
    }

    await tx.query(
      `UPDATE teams
       SET remaining_purse_lakhs = remaining_purse_lakhs - $1,
           total_spending_lakhs = total_spending_lakhs + $1,
           players_purchased_count = players_purchased_count + 1
       WHERE id = $2`,
      [soldPrice, winningTeamId]
    );

    await tx.query(
      `UPDATE players
       SET auction_status = 'sold',
           sold_price_lakhs = $1,
           sold_to_team_id = $2,
           sold_at = NOW(),
           updated_at = NOW()
       WHERE id = $3`,
      [soldPrice, winningTeamId, playerId]
    );

    await tx.query(
      `UPDATE auction_player_pool
       SET pool_status = 'sold', updated_at = NOW()
       WHERE player_id = $1`,
      [playerId]
    );

    await tx.query(
      `INSERT INTO team_squads (id, auction_room_id, team_id, player_id, purchase_price_lakhs)
       VALUES ($1, $2, $3, $4, $5)`,
      [generateUuid(), room.id, winningTeamId, playerId, soldPrice]
    );

    await tx.query(
      `UPDATE auction_rooms
       SET current_player_id = NULL,
           current_highest_bid_lakhs = NULL,
           current_leading_team_id = NULL,
           current_leading_captain_id = NULL,
           timer_ends_at = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [room.id]
    );

    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, team_id, payload_json)
       VALUES ($1, $2, 'PLAYER_SOLD', 'host', $3, $4, $5::jsonb)`,
      [
        generateUuid(),
        room.id,
        playerId,
        winningTeamId,
        JSON.stringify({
          playerName: player.player_name,
          role: player.role,
          teamName: team.team_name,
          soldPriceLakhs: soldPrice,
          formattedPrice: formatLakhs(soldPrice),
        }),
      ]
    );

    return {
      roomCode: code,
      playerId,
      playerName: player.player_name,
      playerRole: player.role,
      playerPhotoUrl: player.photo_url,
      teamId: winningTeamId,
      teamName: team.team_name,
      teamShortCode: team.team_short_code,
      teamColor: team.team_color,
      teamLogoUrl: team.team_logo_url,
      soldPriceLakhs: soldPrice,
    };
  });

  emitToRoom(code, 'auction:sold', saleSummary);
  const state = await broadcastFullState(code);
  if (room.auction_status === 'live') {
    scheduleAutoNextPlayer(code);
  }
  return { saleSummary, state };
}

async function markPlayerSold(roomCode) {
  return withRoomLock(roomCode, async () => settleSoldInternal(roomCode));
}

async function settleUnsoldInternal(roomCode) {
  const code = String(roomCode).toUpperCase();
  const room = await getRoomByCode(code);
  if (!room.current_player_id) {
    throw httpError(400, 'No active player on stage to mark as UNSOLD.');
  }

  clearRoomTimer(code);
  pausedRemainingByRoom.delete(code);

  const playerId = room.current_player_id;
  const summary = await db.transaction(async (tx) => {
    const playerRes = await tx.query('SELECT * FROM players WHERE id = $1', [playerId]);
    const player = playerRes.rows[0];

    await tx.query(
      `UPDATE players SET auction_status = 'unsold', updated_at = NOW() WHERE id = $1`,
      [playerId]
    );
    await tx.query(
      `UPDATE auction_player_pool SET pool_status = 'unsold', updated_at = NOW() WHERE player_id = $1`,
      [playerId]
    );
    await tx.query(
      `UPDATE auction_rooms
       SET current_player_id = NULL,
           current_highest_bid_lakhs = NULL,
           current_leading_team_id = NULL,
           current_leading_captain_id = NULL,
           timer_ends_at = NULL,
           updated_at = NOW()
       WHERE id = $1`,
      [room.id]
    );
    await tx.query(
      `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, payload_json)
       VALUES ($1, $2, 'PLAYER_UNSOLD', 'host', $3, $4::jsonb)`,
      [generateUuid(), room.id, playerId, JSON.stringify({ playerName: player.player_name, role: player.role })]
    );

    return {
      roomCode: code,
      playerId,
      playerName: player.player_name,
      playerRole: player.role,
    };
  });

  emitToRoom(code, 'auction:unsold', summary);
  const state = await broadcastFullState(code);
  if (room.auction_status === 'live') {
    scheduleAutoNextPlayer(code);
  }
  return { summary, state };
}

async function markPlayerUnsold(roomCode) {
  return withRoomLock(roomCode, async () => settleUnsoldInternal(roomCode));
}

async function reauctionUnsoldPlayer(roomCode, playerId) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    clearAutoNextTimer(code);
    const room = await getRoomByCode(code);
    if (room.auction_status === 'completed') {
      throw httpError(400, 'Cannot re-auction players after the auction has ended.');
    }

    const res = await db.query(
      'SELECT * FROM players WHERE id = $1 AND auction_room_id = $2',
      [playerId, room.id]
    );
    if (res.rows.length === 0) {
      throw httpError(404, 'Player not found.');
    }
    const player = res.rows[0];
    if (player.auction_status !== 'unsold') {
      throw httpError(400, 'Only UNSOLD players can be re-auctioned.');
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE players SET auction_status = 'pending', updated_at = NOW() WHERE id = $1`,
        [playerId]
      );
      await tx.query(
        `UPDATE auction_player_pool
         SET pool_status = 'queued', round_number = round_number + 1, updated_at = NOW()
         WHERE player_id = $1`,
        [playerId]
      );
      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, payload_json)
         VALUES ($1, $2, 'PLAYER_REAUCTION_QUEUED', 'host', $3, $4::jsonb)`,
        [generateUuid(), room.id, playerId, JSON.stringify({ playerName: player.player_name })]
      );
    });

    if (!room.current_player_id) {
      await selectNextPlayerInternal(code, playerId);
    }

    return broadcastFullState(code);
  });
}

async function reauctionAllUnsold(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    clearAutoNextTimer(code);
    const room = await getRoomByCode(code);
    if (room.auction_status === 'completed') {
      throw httpError(400, 'Cannot re-auction players after the auction has ended.');
    }

    const unsoldRes = await db.query(
      `SELECT id FROM players WHERE auction_room_id = $1 AND auction_status = 'unsold'`,
      [room.id]
    );
    if (unsoldRes.rows.length === 0) {
      throw httpError(400, 'There are no unsold players to resend.');
    }

    await db.transaction(async (tx) => {
      await tx.query(
        `UPDATE players SET auction_status = 'pending', updated_at = NOW()
         WHERE auction_room_id = $1 AND auction_status = 'unsold'`,
        [room.id]
      );
      await tx.query(
        `UPDATE auction_player_pool
         SET pool_status = 'queued', round_number = round_number + 1, updated_at = NOW()
         WHERE auction_room_id = $1 AND pool_status = 'unsold'`,
        [room.id]
      );
      if (room.auction_status === 'paused') {
        await tx.query(
          `UPDATE auction_rooms SET auction_status = 'live', updated_at = NOW() WHERE id = $1`,
          [room.id]
        );
      }
      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
         VALUES ($1, $2, 'ALL_UNSOLD_REQUEUED', 'host', $3::jsonb)`,
        [generateUuid(), room.id, JSON.stringify({ count: unsoldRes.rows.length })]
      );
    });

    const refreshed = await getRoomByCode(code);
    if (!refreshed.current_player_id && refreshed.auction_status === 'live') {
      await selectNextPlayerInternal(code, null);
    }

    return broadcastFullState(code);
  });
}

async function undoLastSale(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    clearAutoNextTimer(code);
    const room = await getRoomByCode(code);
    if (room.auction_status === 'completed') {
      throw httpError(400, 'Cannot undo sales after the auction is finalized.');
    }

    const undone = await db.transaction(async (tx) => {
      const lastRes = await tx.query(
        `SELECT ts.*, p.player_name, t.team_name
         FROM team_squads ts
         JOIN players p ON p.id = ts.player_id
         JOIN teams t ON t.id = ts.team_id
         WHERE ts.auction_room_id = $1
         ORDER BY ts.acquired_at DESC
         LIMIT 1`,
        [room.id]
      );
      if (lastRes.rows.length === 0) {
        throw httpError(400, 'No completed sales to undo.');
      }
      const lastSale = lastRes.rows[0];
      const refund = Number(lastSale.purchase_price_lakhs);

      await tx.query(
        `UPDATE teams
         SET remaining_purse_lakhs = remaining_purse_lakhs + $1,
             total_spending_lakhs = GREATEST(0, total_spending_lakhs - $1),
             players_purchased_count = GREATEST(0, players_purchased_count - 1)
         WHERE id = $2`,
        [refund, lastSale.team_id]
      );

      await tx.query('DELETE FROM team_squads WHERE id = $1', [lastSale.id]);

      await tx.query(
        `UPDATE players
         SET auction_status = 'pending',
             sold_price_lakhs = NULL,
             sold_to_team_id = NULL,
             sold_at = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [lastSale.player_id]
      );

      await tx.query(
        `UPDATE auction_player_pool SET pool_status = 'queued', updated_at = NOW() WHERE player_id = $1`,
        [lastSale.player_id]
      );

      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, player_id, team_id, payload_json)
         VALUES ($1, $2, 'SALE_UNDONE', 'host', $3, $4, $5::jsonb)`,
        [
          generateUuid(),
          room.id,
          lastSale.player_id,
          lastSale.team_id,
          JSON.stringify({
            playerName: lastSale.player_name,
            teamName: lastSale.team_name,
            refundedLakhs: refund,
          }),
        ]
      );

      return {
        playerId: lastSale.player_id,
        playerName: lastSale.player_name,
        teamName: lastSale.team_name,
        refundedLakhs: refund,
      };
    });

    emitToRoom(code, 'auction:undo', undone);
    const state = await broadcastFullState(code);
    return { undone, state };
  });
}

async function endAuction(roomCode) {
  return withRoomLock(roomCode, async () => {
    const code = String(roomCode).toUpperCase();
    const room = await getRoomByCode(code);
    clearRoomTimer(code);
    clearAutoNextTimer(code);
    pausedRemainingByRoom.delete(code);

    await db.transaction(async (tx) => {
      // If a player is currently live without settlement, return them to unsold
      if (room.current_player_id) {
        await tx.query(
          `UPDATE players SET auction_status = 'unsold', updated_at = NOW()
           WHERE id = $1 AND auction_status = 'live'`,
          [room.current_player_id]
        );
        await tx.query(
          `UPDATE auction_player_pool SET pool_status = 'unsold', updated_at = NOW()
           WHERE player_id = $1 AND pool_status = 'active'`,
          [room.current_player_id]
        );
      }

      await tx.query(
        `UPDATE auction_rooms
         SET auction_status = 'completed',
             registration_locked = true,
             current_player_id = NULL,
             current_highest_bid_lakhs = NULL,
             current_leading_team_id = NULL,
             current_leading_captain_id = NULL,
             timer_ends_at = NULL,
             updated_at = NOW()
         WHERE id = $1`,
        [room.id]
      );

      await tx.query(
        `INSERT INTO auction_events (id, auction_room_id, event_type, actor_role, payload_json)
         VALUES ($1, $2, 'AUCTION_ENDED', 'host', '{}'::jsonb)`,
        [generateUuid(), room.id]
      );
    });

    const results = await getAuctionResults(code);
    const highest = results.stats.highestPricedPlayer;

    await db.query(
      `INSERT INTO auction_results (
        id, auction_room_id, total_players, total_sold, total_unsold,
        highest_priced_player_id, highest_price_lakhs, summary_json
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)
      ON CONFLICT (auction_room_id) DO UPDATE SET
        total_players = EXCLUDED.total_players,
        total_sold = EXCLUDED.total_sold,
        total_unsold = EXCLUDED.total_unsold,
        highest_priced_player_id = EXCLUDED.highest_priced_player_id,
        highest_price_lakhs = EXCLUDED.highest_price_lakhs,
        summary_json = EXCLUDED.summary_json,
        completed_at = NOW()`,
      [
        generateUuid(),
        room.id,
        results.stats.totalPlayers,
        results.stats.totalSold,
        results.stats.totalUnsold,
        highest ? highest.id : null,
        highest ? highest.purchasePriceLakhs : null,
        JSON.stringify({
          teamsCount: results.teams.length,
          completedAt: new Date().toISOString(),
        }),
      ]
    );

    emitToRoom(code, 'auction:completed', { roomCode: code, results });
    const state = await broadcastFullState(code);
    return { results, state };
  });
}

async function recordSpectatorJoin(roomCode, sessionId, displayLabel = 'Spectator') {
  try {
    const room = await getRoomByCode(roomCode);
    await db.query(
      `INSERT INTO spectators (id, auction_room_id, spectator_session_id, display_label)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (auction_room_id, spectator_session_id)
       DO UPDATE SET last_seen_at = NOW()`,
      [generateUuid(), room.id, String(sessionId).slice(0, 64), String(displayLabel).slice(0, 64)]
    );
  } catch {
    // Non-fatal telemetry
  }
}

module.exports = {
  setSocketIo,
  getAuctionState,
  broadcastFullState,
  updateAuctionSettings,
  startAuction,
  pauseAuction,
  resumeAuction,
  selectNextPlayer,
  resetPlayerTimer,
  placeBid,
  markPlayerSold,
  markPlayerUnsold,
  reauctionUnsoldPlayer,
  reauctionAllUnsold,
  undoLastSale,
  endAuction,
  recordSpectatorJoin,
  clearRoomTimer,
  clearAutoNextTimer,
  emitRoomDeleted: (roomCode) => emitToRoom(roomCode, 'room:deleted', { roomCode: String(roomCode).toUpperCase() }),
};
