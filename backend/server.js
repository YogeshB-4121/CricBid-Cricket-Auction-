const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');

const env = require('./config/env');
const { runMigrations } = require('./db/migrate');
const { closeDatabase } = require('./config/database');
const { verifySessionToken } = require('./middleware/auth');
const { apiLimiter } = require('./middleware/rateLimiter');
const { errorHandler } = require('./middleware/errorHandler');
const auctionEngine = require('./services/auctionEngine');

const authRoutes = require('./routes/authRoutes');
const roomRoutes = require('./routes/roomRoutes');
const captainRoutes = require('./routes/captainRoutes');
const hostRoutes = require('./routes/hostRoutes');
const publicRoutes = require('./routes/publicRoutes');
const pageRoutes = require('./routes/pageRoutes');

function parseCookiesHeader(cookieHeader) {
  const result = {};
  if (!cookieHeader) return result;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      result[k] = v;
    }
  });
  return result;
}

let readyPromise = null;
function ensureReady() {
  if (!readyPromise) {
    readyPromise = runMigrations().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

function createServerApp(existingApp = null) {
  const app = existingApp || express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: true, credentials: true },
  });

  auctionEngine.setSocketIo(io);
  if (!env.IS_VERCEL) {
    fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", 'ws:', 'wss:', 'https:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());

  // Static assets (served by Vercel CDN from /public in production, and Express locally)
  const publicDir = path.resolve(__dirname, '../public');
  const frontendDir = path.resolve(__dirname, '../frontend');
  app.use(express.static(publicDir));
  if (!env.IS_VERCEL) {
    app.use('/uploads', express.static(env.UPLOAD_DIR));
  }

  // Ensure DB schema is ready on cold starts (Vercel serverless & local)
  app.use(async (_req, _res, next) => {
    try {
      await ensureReady();
      next();
    } catch (err) {
      next(err);
    }
  });

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, app: env.APP_NAME, time: new Date().toISOString() });
  });

  // API Routes
  app.use('/api', apiLimiter);
  app.use('/api/auth', authRoutes);
  app.use('/api/rooms', roomRoutes);
  app.use('/api/captain', captainRoutes);
  app.use('/api/host', hostRoutes);
  app.use('/api/public', publicRoutes);

  // Unknown API endpoints return JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Frontend Pages
  app.use('/', pageRoutes);

  // Fallback 404 page
  app.use((_req, res) => {
    res.status(404).sendFile(path.join(frontendDir, 'pages', '404.html'));
  });

  app.use(errorHandler);

  // Socket.IO Real-time Gateway
  io.use((socket, next) => {
    const authToken = socket.handshake.auth && socket.handshake.auth.token;
    const cookies = parseCookiesHeader(socket.handshake.headers.cookie);
    const token = authToken || cookies.cricbid_token || null;
    socket.user = token ? verifySessionToken(token) : null;
    next();
  });

  io.on('connection', (socket) => {
    socket.on('room:join', async (payload = {}, ack) => {
      try {
        await ensureReady();
        const roomCode = String(payload.roomCode || '').trim().toUpperCase();
        const mode = payload.mode || 'spectator';
        if (!roomCode) {
          if (ack) ack({ ok: false, error: 'Room code is required.' });
          return;
        }

        // Re-check room-scoped cookie if token wasn't explicitly passed in handshake
        if (!socket.user && socket.handshake.headers.cookie) {
          const cookies = parseCookiesHeader(socket.handshake.headers.cookie);
          const scoped = cookies[`cricbid_auth_${roomCode}`];
          if (scoped) {
            socket.user = verifySessionToken(scoped);
          }
        }

        await socket.join(`room:${roomCode}`);
        socket.data.roomCode = roomCode;
        socket.data.mode = mode;

        if (mode === 'spectator') {
          await socket.join(`spectators:${roomCode}`);
          await auctionEngine.recordSpectatorJoin(roomCode, payload.spectatorSessionId || socket.id);
        }

        const state = await auctionEngine.getAuctionState(roomCode);
        io.to(`room:${roomCode}`).emit('room:spectator_count', {
          spectatorCount: state.spectatorCount,
        });

        socket.emit('auction:state', state);
        if (ack) ack({ ok: true, state });
      } catch (err) {
        if (ack) ack({ ok: false, error: err.message || 'Unable to join room.' });
      }
    });

    socket.on('auction:place_bid', async (payload = {}, ack) => {
      try {
        const roomCode = String(payload.roomCode || socket.data.roomCode || '').trim().toUpperCase();
        const user = socket.user;
        if (!user || user.role !== 'captain' || user.roomCode !== roomCode) {
          const msg = 'Unauthorized: only an authenticated captain for this room can place bids.';
          if (ack) ack({ ok: false, error: msg });
          socket.emit('auction:error', { error: msg });
          return;
        }
        const state = await auctionEngine.placeBid({
          roomCode,
          captainId: user.captainId,
          teamId: user.teamId,
          bidAmountLakhs: payload.bidAmountLakhs,
        });
        if (ack) ack({ ok: true, state });
      } catch (err) {
        const msg = err.message || 'Failed to place bid.';
        if (ack) ack({ ok: false, error: msg });
        socket.emit('auction:error', { error: msg });
      }
    });

    socket.on('disconnect', async () => {
      const code = socket.data.roomCode;
      if (code && socket.data.mode === 'spectator') {
        try {
          const state = await auctionEngine.getAuctionState(code);
          io.to(`room:${code}`).emit('room:spectator_count', {
            spectatorCount: state.spectatorCount,
          });
        } catch {
          // Ignore cleanup errors
        }
      }
    });
  });

  return { app, server, io };
}

async function startServer(port = env.PORT) {
  await ensureReady();
  const { app, server, io } = createServerApp();
  await new Promise((resolve) => {
    server.listen(port, resolve);
  });
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  console.log(`[${env.APP_NAME}] Server listening on http://localhost:${actualPort}`);
  return { app, server, io, port: actualPort };
}

if (require.main === module) {
  let running = null;
  const shutdown = async () => {
    if (running) {
      running.io.close();
      await new Promise((resolve) => running.server.close(resolve));
    }
    await closeDatabase();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  startServer()
    .then((handle) => {
      running = handle;
    })
    .catch(async (err) => {
      console.error('[startup] Fatal error:', err);
      await closeDatabase();
      process.exit(1);
    });
}

module.exports = {
  createServerApp,
  startServer,
  ensureReady,
};
