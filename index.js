const { createServerApp, startServer } = require('./backend/server');
const { closeDatabase } = require('./backend/config/database');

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
} else {
  // Export the HTTP server (with Express + Socket.IO attached) for Vercel Fluid Compute
  const { server } = createServerApp();
  module.exports = server;
}
