process.env.NODE_ENV = 'test';
process.env.PGLITE_DATA_DIR = ':memory:';
process.env.JWT_SECRET = 'test-suite-jwt-secret-key-for-cricbid-arena-2026';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { io: ioClient } = require('socket.io-client');
const { startServer } = require('../backend/server');
const { closeDatabase } = require('../backend/config/database');

let baseUrl = '';
let serverHandle = null;

async function api(path, { method = 'GET', body = null, token = null } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
  const ct = res.headers.get('content-type') || '';
  const data = ct.includes('application/json')
    ? await res.json()
    : ct.includes('application/pdf')
      ? Buffer.from(await res.arrayBuffer())
      : await res.text();
  return { status: res.status, headers: res.headers, data };
}

function connectSocket(token = null) {
  return new Promise((resolve, reject) => {
    const socket = ioClient(baseUrl, {
      auth: token ? { token } : {},
      transports: ['websocket'],
      forceNew: true,
    });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (ack) => resolve(ack));
  });
}

describe('CricBid Arena End-to-End Auction Workflow', () => {
  before(async () => {
    serverHandle = await startServer(0);
    baseUrl = `http://localhost:${serverHandle.port}`;
  });

  after(async () => {
    if (serverHandle) {
      serverHandle.io.close();
      if (typeof serverHandle.server.closeAllConnections === 'function') {
        serverHandle.server.closeAllConnections();
      }
      await new Promise((resolve) => serverHandle.server.close(resolve));
    }
    await closeDatabase();
  });

  it('executes full setup, captain isolation, Socket.IO bidding, undo, results, exports, and all 16 pages', async () => {
    // 1. Create Auction Room (3 teams)
    const createRes = await api('/api/rooms', {
      method: 'POST',
      body: {
        roomName: 'Premier Test Auction 2026',
        hostName: 'Test Commissioner',
        hostPasscode: 'hostpass123',
        numberOfTeams: 3,
        bidTimerSeconds: 15,
      },
    });
    assert.equal(createRes.status, 201);
    const { room, token: hostToken } = createRes.data;
    const roomCode = room.roomCode;
    assert.ok(roomCode);
    assert.equal(room.startingPurseLakhs, 10000);

    // Verify logo asset is served cleanly
    const logoRes = await fetch(`${baseUrl}/assets/cricbid-logo.jpg`);
    assert.equal(logoRes.status, 200);

    // 2. Ensure captain credential cannot match roomCode
    const sameCodeTeams = [
      {
        teamName: 'Royal Challengers Bengaluru',
        captainName: 'Captain One',
        captainUsername: 'captain1',
        captainCredential: roomCode,
        teamColor: '#dc2626',
      },
      {
        teamName: 'Chennai Super Kings',
        captainName: 'Captain Two',
        captainUsername: 'captain2',
        captainCredential: 'pass2222',
        teamColor: '#eab308',
      },
    ];
    const rejectSameCred = await api(`/api/rooms/${roomCode}/teams`, {
      method: 'PUT',
      token: hostToken,
      body: { teams: sameCodeTeams },
    });
    assert.equal(rejectSameCred.status, 400);

    // Setup 3 Teams & Captains with distinct credentials
    const teamsPayload = [
      {
        teamName: 'Royal Challengers Bengaluru',
        captainName: 'Captain One',
        captainUsername: 'captain1',
        captainCredential: 'pass1111',
        teamColor: '#dc2626',
      },
      {
        teamName: 'Chennai Super Kings',
        captainName: 'Captain Two',
        captainUsername: 'captain2',
        captainCredential: 'pass2222',
        teamColor: '#eab308',
      },
      {
        teamName: 'Mumbai Indians',
        captainName: 'Captain Three',
        captainUsername: 'captain3',
        captainCredential: 'pass3333',
        teamColor: '#2563eb',
      },
    ];

    const saveTeamsRes = await api(`/api/rooms/${roomCode}/teams`, {
      method: 'PUT',
      token: hostToken,
      body: { teams: teamsPayload },
    });
    assert.equal(saveTeamsRes.status, 200);
    assert.equal(saveTeamsRes.data.teams.length, 3);

    const confirmRes = await api(`/api/rooms/${roomCode}/confirm-teams`, {
      method: 'POST',
      token: hostToken,
    });
    assert.equal(confirmRes.status, 200);
    assert.equal(confirmRes.data.confirmed, true);
    const teams = confirmRes.data.teams;

    // 3. Captain Logins using ONLY Captain Access Credential
    const cap1Login = await api('/api/auth/captain-login', {
      method: 'POST',
      body: { credential: 'pass1111' },
    });
    assert.equal(cap1Login.status, 200);
    assert.equal(cap1Login.data.user.roomCode, roomCode);
    const cap1Token = cap1Login.data.token;

    const cap2Login = await api('/api/auth/captain-login', {
      method: 'POST',
      body: { credential: 'pass2222' },
    });
    assert.equal(cap2Login.status, 200);
    const cap2Token = cap2Login.data.token;

    // Room code as captain credential is rejected
    const badCredLogin = await api('/api/auth/captain-login', {
      method: 'POST',
      body: { credential: roomCode },
    });
    assert.equal(badCredLogin.status, 401);

    // Removed invite-token route should return 404
    const removedInviteRes = await fetch(`${baseUrl}/join/some-token`);
    assert.equal(removedInviteRes.status, 404);

    // 4. Host Registers Players & Base Prices (all 4 roles); Captains are blocked from registering
    const capBlockedRes = await api(`/api/captain/rooms/${roomCode}/players`, {
      method: 'POST',
      token: cap1Token,
      body: { playerName: 'Unauthorized Captain Add', role: 'Batter', basePriceLakhs: 100 },
    });
    assert.equal(capBlockedRes.status, 403);

    const p1Res = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: 'Virat Kohli', role: 'Batter', basePriceLakhs: 200, nationality: 'India', age: 36 },
    });
    assert.equal(p1Res.status, 201);
    const p1Id = p1Res.data.player.id;

    const p2Res = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: 'Jasprit Bumrah', role: 'Bowler', basePriceLakhs: 150, nationality: 'India' },
    });
    assert.equal(p2Res.status, 201);
    const p2Id = p2Res.data.player.id;

    const p3Res = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: 'Hardik Pandya', role: 'All-Rounder', basePriceLakhs: 200 },
    });
    assert.equal(p3Res.status, 201);

    const p4Res = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: 'Rishabh Pant', role: 'Batter-Wicketkeeper', basePriceLakhs: 150 },
    });
    assert.equal(p4Res.status, 201);

    // Host updates base price for p1
    const editRes = await api(`/api/host/rooms/${roomCode}/players/${p1Id}`, {
      method: 'PUT',
      token: hostToken,
      body: { basePriceLakhs: 200 },
    });
    assert.equal(editRes.status, 200);

    // Duplicate player name blocked
    const dupRes = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: '  virat   kohli ', role: 'Batter', basePriceLakhs: 100 },
    });
    assert.equal(dupRes.status, 409);

    // 5. Host locks registration -> cannot add new player until reopened
    const lockRes = await api(`/api/host/rooms/${roomCode}/lock-registration`, {
      method: 'POST',
      token: hostToken,
      body: { locked: true },
    });
    assert.equal(lockRes.status, 200);

    const blockedAdd = await api(`/api/host/rooms/${roomCode}/players`, {
      method: 'POST',
      token: hostToken,
      body: { playerName: 'Late Player', role: 'Batter', basePriceLakhs: 50 },
    });
    assert.equal(blockedAdd.status, 403);

    // 6. Connect Socket.IO clients (Captain 1, Captain 2, Spectator)
    const sockCap1 = await connectSocket(cap1Token);
    const sockCap2 = await connectSocket(cap2Token);
    const sockSpec = await connectSocket(null);

    try {
      const spectatorEvents = [];
      sockSpec.on('auction:bid', (b) => spectatorEvents.push({ type: 'bid', ...b }));
      sockSpec.on('auction:sold', (s) => spectatorEvents.push({ type: 'sold', ...s }));

      await emitAck(sockCap1, 'room:join', { roomCode, mode: 'captain' });
      await emitAck(sockCap2, 'room:join', { roomCode, mode: 'captain' });
      const specJoin = await emitAck(sockSpec, 'room:join', { roomCode, mode: 'spectator', spectatorSessionId: 'e2e-spec-1' });
      assert.equal(specJoin.ok, true);

      // Spectator cannot place bids
      const specBidAck = await emitAck(sockSpec, 'auction:place_bid', { roomCode, bidAmountLakhs: 200 });
      assert.equal(specBidAck.ok, false);

      // 7. Start Auction & place real-time bids
      const startRes = await api(`/api/host/rooms/${roomCode}/auction/start`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(startRes.status, 200);
      assert.equal(startRes.data.state.room.auctionStatus, 'live');
      assert.equal(startRes.data.state.currentPlayer.id, p1Id);

      // Captain 1 bids opening base price 200L (₹2 Cr)
      const bid1 = await emitAck(sockCap1, 'auction:place_bid', { roomCode, bidAmountLakhs: 200 });
      assert.equal(bid1.ok, true);
      assert.equal(bid1.state.room.currentHighestBidLakhs, 200);

      // Captain 2 cannot bid above ₹100 Cr (10000L)
      const overBid = await emitAck(sockCap2, 'auction:place_bid', { roomCode, bidAmountLakhs: 10500 });
      assert.equal(overBid.ok, false);

      // Host Pause & Resume test
      const pauseRes = await api(`/api/host/rooms/${roomCode}/auction/pause`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(pauseRes.status, 200);
      assert.equal(pauseRes.data.state.room.auctionStatus, 'paused');

      // Bidding while paused is blocked
      const pausedBid = await emitAck(sockCap2, 'auction:place_bid', { roomCode, bidAmountLakhs: 250 });
      assert.equal(pausedBid.ok, false);

      const resumeRes = await api(`/api/host/rooms/${roomCode}/auction/resume`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(resumeRes.status, 200);
      assert.equal(resumeRes.data.state.room.auctionStatus, 'live');

      // Captain 2 outbids to 250L (₹2.5 Cr)
      const bid2 = await emitAck(sockCap2, 'auction:place_bid', { roomCode, bidAmountLakhs: 250 });
      assert.equal(bid2.ok, true);
      assert.equal(bid2.state.room.currentHighestBidLakhs, 250);
      assert.equal(bid2.state.leadingTeam.id, teams[1].id);

      // 8. Host marks Player 1 SOLD -> Team 2 purse becomes 10000 - 250 = 9750
      const sold1 = await api(`/api/host/rooms/${roomCode}/auction/sold`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(sold1.status, 200);
      const t2AfterSold = sold1.data.state.teams.find((t) => t.id === teams[1].id);
      assert.equal(t2AfterSold.remainingPurseLakhs, 9750);
      assert.equal(t2AfterSold.playersPurchasedCount, 1);

      // 9. Host undoes last sale -> Team 2 purse refunded to 10000
      const undoRes = await api(`/api/host/rooms/${roomCode}/auction/undo-sale`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(undoRes.status, 200);
      const t2AfterUndo = undoRes.data.state.teams.find((t) => t.id === teams[1].id);
      assert.equal(t2AfterUndo.remainingPurseLakhs, 10000);
      assert.equal(t2AfterUndo.playersPurchasedCount, 0);

      // 10. Re-sell Player 1 and verify automatic line-by-line advance to Player 2
      await api(`/api/host/rooms/${roomCode}/auction/next-player`, {
        method: 'POST',
        token: hostToken,
        body: { playerId: p1Id },
      });
      await emitAck(sockCap1, 'auction:place_bid', { roomCode, bidAmountLakhs: 300 });
      await api(`/api/host/rooms/${roomCode}/auction/sold`, { method: 'POST', token: hostToken });

      // Wait for automatic line-by-line progression (2.5s delay + buffer)
      await new Promise((r) => setTimeout(r, 2750));
      const stateAfterAutoNext = await api(`/api/public/rooms/${roomCode}/state`);
      assert.equal(stateAfterAutoNext.data.currentPlayer.id, p2Id);

      // Mark p2 UNSOLD -> test Resend All Unsold Players back to stage
      await api(`/api/host/rooms/${roomCode}/auction/unsold`, { method: 'POST', token: hostToken });
      // Wait for auto-next to advance past p3 & p4 or pick p3/p4 unsold
      await new Promise((r) => setTimeout(r, 2750));
      await api(`/api/host/rooms/${roomCode}/auction/unsold`, { method: 'POST', token: hostToken });
      await new Promise((r) => setTimeout(r, 2750));
      await api(`/api/host/rooms/${roomCode}/auction/unsold`, { method: 'POST', token: hostToken });
      await new Promise((r) => setTimeout(r, 2750));

      // All queued players exhausted -> Host resends all unsold players!
      const reAllRes = await api(`/api/host/rooms/${roomCode}/auction/reauction-all`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(reAllRes.status, 200);
      assert.equal(reAllRes.data.state.currentPlayer.id, p2Id);

      await emitAck(sockCap2, 'auction:place_bid', { roomCode, bidAmountLakhs: 150 });
      await api(`/api/host/rooms/${roomCode}/auction/sold`, { method: 'POST', token: hostToken });

      // Ensure spectator received live Socket.IO events
      await new Promise((r) => setTimeout(r, 120));
      assert.ok(spectatorEvents.some((e) => e.type === 'bid'));
      assert.ok(spectatorEvents.some((e) => e.type === 'sold'));

      // 11. End Auction -> Verify Final Results, Squad, PDF, CSV
      const endRes = await api(`/api/host/rooms/${roomCode}/auction/end`, {
        method: 'POST',
        token: hostToken,
      });
      assert.equal(endRes.status, 200);
      assert.equal(endRes.data.results.room.auctionStatus, 'completed');
      assert.equal(endRes.data.results.stats.totalSold, 2);

      const squadRes = await api(`/api/public/rooms/${roomCode}/teams/${teams[0].id}/squad`);
      assert.equal(squadRes.status, 200);
      assert.equal(squadRes.data.squad.length, 1);
      assert.equal(squadRes.data.team.remainingPurseLakhs, 9700);

      const pdfRes = await api(`/api/public/rooms/${roomCode}/teams/${teams[0].id}/pdf`);
      assert.equal(pdfRes.status, 200);
      assert.equal(pdfRes.data.subarray(0, 4).toString('ascii'), '%PDF');

      const csvRes = await api(`/api/public/rooms/${roomCode}/teams/${teams[0].id}/report`);
      assert.equal(csvRes.status, 200);
      assert.ok(csvRes.data.includes('Virat Kohli'));

      // 12. Verify all HTML routes + 404 route
      const routes200 = [
        '/',
        '/create',
        `/setup/${roomCode}/teams-count`,
        `/setup/${roomCode}/teams`,
        '/captain/login',
        `/auction/${roomCode}/captain`,
        `/auction/${roomCode}/captain/players`,
        `/auction/${roomCode}/host/pool`,
        `/auction/${roomCode}/lobby`,
        `/auction/${roomCode}/host`,
        `/auction/${roomCode}/live`,
        `/auction/${roomCode}/watch`,
        `/auction/${roomCode}/squad/${teams[0].id}`,
        `/auction/${roomCode}/results`,
        `/auction/${roomCode}/team/${teams[0].id}`,
      ];
      for (const route of routes200) {
        const pageRes = await fetch(`${baseUrl}${route}`);
        assert.equal(pageRes.status, 200, `Expected HTTP 200 for ${route}`);
      }
      const notFoundRes = await fetch(`${baseUrl}/non-existent-page-xyz`);
      assert.equal(notFoundRes.status, 404);

      // 13. Delete recent auction room (requires host auth or passcode)
      const unauthDel = await api(`/api/rooms/${roomCode}`, { method: 'DELETE' });
      assert.equal(unauthDel.status, 401);

      const wrongPassDel = await api(`/api/rooms/${roomCode}`, {
        method: 'DELETE',
        body: { passcode: 'wrong-passcode' },
      });
      assert.equal(wrongPassDel.status, 401);

      const validDel = await api(`/api/rooms/${roomCode}`, {
        method: 'DELETE',
        body: { passcode: 'hostpass123' },
      });
      assert.equal(validDel.status, 200);
      assert.equal(validDel.data.deleted, true);

      const afterDelGet = await api(`/api/rooms/${roomCode}`);
      assert.equal(afterDelGet.status, 404);
    } finally {
      sockCap1.disconnect();
      sockCap2.disconnect();
      sockSpec.disconnect();
    }
  });
});
